import {BadRequestException, Inject, Injectable, NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../database/prisma.module';
import {
  availabilityFor, RENTAL_SCHEDULE, rentalWindow, type RentalWindow, type ScheduleReader,
} from './availability';
import type {RentalDatesQuery, VehicleAvailabilityQuery, VehicleSearchQuery} from './search.dto';

type CatalogRow = {
  id: string;
  provider_type: 'C2C' | 'B2C';
  provider_name: string | null;
  details: Prisma.JsonObject;
  daily_price: string;
  price_id: string;
  price_effective_at: Date | string;
  cover_id: string;
};

const projection = Prisma.sql`id, provider_type, provider_name, details, daily_price::text, price_id, price_effective_at, cover_id`;
const sortColumns = {
  name: Prisma.sql`matches.name_sort COLLATE "C"`,
  price: Prisma.sql`matches.daily_price`,
  updated: Prisma.sql`matches.updated_at`,
};

function normalize(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/đ/g, 'd').trim().replace(/\s+/g, ' ');
}

function folded(expression: Prisma.Sql) {
  return Prisma.sql`trim(regexp_replace(
    lower(translate(regexp_replace(normalize(${expression}, NFD), ${'[\u0300-\u036f]'}, '', 'g'), 'Đđ', 'dd')),
    '[[:space:]]+', ' ', 'g'
  ))`;
}

const name = folded(Prisma.sql`concat_ws(' ', details->>'brand', details->>'model', details->>'trimName')`);
const pickup = folded(Prisma.sql`details->>'pickupLocation'`);

const attributes = {
  brand: Prisma.sql`details->>'brand'`,
  model: Prisma.sql`details->>'model'`,
  category: Prisma.sql`details->>'category'`,
  transmission: Prisma.sql`details->>'transmission'`,
  fuelType: Prisma.sql`details->>'fuel'`,
} as const;

function conditions(query: VehicleSearchQuery) {
  const filters: Prisma.Sql[] = [];
  for (const key of Object.keys(attributes) as (keyof typeof attributes)[]) {
    const value = query[key];
    if (value) filters.push(Prisma.sql`${folded(attributes[key])} = ${normalize(value)}`);
  }
  if (query.keyword) {
    const words = normalize(query.keyword).split(' ').filter(Boolean);
    for (const word of new Set(words)) {
      filters.push(Prisma.sql`(strpos(${name}, ${word}) > 0 OR strpos(${pickup}, ${word}) > 0)`);
    }
  }
  if (query.location) filters.push(Prisma.sql`strpos(${pickup}, ${normalize(query.location)}) > 0`);
  if (query.providerType) filters.push(Prisma.sql`provider_type = ${query.providerType}`);
  if (query.seats !== undefined) filters.push(Prisma.sql`details->'seats' = to_jsonb(${query.seats}::int)`);
  if (query.minPrice !== undefined) filters.push(Prisma.sql`daily_price >= ${query.minPrice}::numeric`);
  if (query.maxPrice !== undefined) filters.push(Prisma.sql`daily_price <= ${query.maxPrice}::numeric`);
  return filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}` : Prisma.empty;
}

function dates(query: RentalDatesQuery, required = false): RentalWindow | null {
  if (!required && !query.startDate && !query.endDate) return null;
  if (!query.startDate || !query.endDate) throw new BadRequestException('Both rental dates are required');
  try {
    return rentalWindow(query.startDate, query.endDate);
  } catch {
    throw new BadRequestException('Invalid rental dates');
  }
}

function publicBase(row: CatalogRow) {
  return {
    id: row.id,
    details: row.details,
    price: {id: row.price_id, dailyPrice: row.daily_price, effectiveAt: row.price_effective_at},
    coverId: row.cover_id,
    depositVnd: null,
    depositStatus: 'POLICY_NOT_CONFIGURED',
  };
}

function publicProvider(row: CatalogRow) {
  return {type: row.provider_type, name: row.provider_name, verified: true};
}

const localTime = 'Asia/Ho_Chi_Minh';

@Injectable()
export class SearchService {
  constructor(
    private readonly db: PrismaService,
    @Inject(RENTAL_SCHEDULE) private readonly schedule: ScheduleReader,
  ) {}

  private async page(query: VehicleSearchQuery) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 12;
    const sortBy = query.sortBy ?? 'updated';
    const direction = (query.sortOrder ?? (sortBy === 'updated' ? 'desc' : 'asc')) === 'asc'
      ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const order = Prisma.sql`${sortColumns[sortBy]} ${direction}, id ASC`;
    const [result] = await this.db.$queryRaw<{total: number; items: CatalogRow[]}[]>(Prisma.sql`
      WITH matches AS (
        SELECT *, ${name} AS name_sort
        FROM public_vehicle_catalog ${conditions(query)}
      ), page_rows AS (
        SELECT ${projection}, row_number() OVER (ORDER BY ${order}) AS ordinal
        FROM matches ORDER BY ${order}
        LIMIT ${limit} OFFSET ${(page - 1) * limit}
      )
      SELECT (SELECT count(*)::int FROM matches) AS total,
        COALESCE((SELECT jsonb_agg(to_jsonb(page_rows) - 'ordinal' ORDER BY ordinal)
          FROM page_rows), '[]'::jsonb) AS items
    `);
    return {...result, page, limit};
  }

  async search(query: VehicleSearchQuery) {
    if (query.minPrice !== undefined && query.maxPrice !== undefined && BigInt(query.minPrice) > BigInt(query.maxPrice)) {
      throw new BadRequestException('Invalid price range');
    }
    const window = dates(query);
    const {items, ...page} = await this.page(query);
    const calendar = window ? await this.calendar(items.map(row => row.id), window) : null;
    return {
      ...page,
      items: items.map(row => ({
        ...publicBase(row), provider: publicProvider(row), availability: calendar?.get(row.id) ?? null,
      })),
    };
  }

  private async calendar(ids: string[], window: RentalWindow) {
    const snapshot = ids.length ? await this.schedule.read(ids, window) : {complete: false, records: []};
    return availabilityFor(ids, window, snapshot);
  }

  async availability(query: VehicleAvailabilityQuery) {
    const window = dates(query, true)!;
    let page: {total: number; page: number; limit: number; items: {id: string}[]};
    if (query.vehicleId) {
      const filters = conditions({location: query.location});
      const items = await this.db.$queryRaw<{id: string}[]>(Prisma.sql`
        SELECT id FROM (SELECT id, details FROM public_vehicle_catalog WHERE id = ${query.vehicleId}::uuid) catalog
        ${filters}
      `);
      if (!items.length) throw new NotFoundException();
      page = {total: 1, page: 1, limit: 1, items};
    } else {
      page = await this.page(query);
    }
    const {items, ...pagination} = page;
    const statuses = await this.calendar(items.map(row => row.id), window);
    return {
      ...pagination,
      startDate: query.startDate,
      endDate: query.endDate,
      timezone: localTime,
      items: items.map(({id}) => ({vehicleId: id, status: statuses.get(id)})),
    };
  }

  private async vehicle(id: string) {
    const [row] = await this.db.$queryRaw<CatalogRow[]>(Prisma.sql`
      SELECT ${projection} FROM public_vehicle_catalog WHERE id = ${id}::uuid
    `);
    if (!row) throw new NotFoundException();
    return row;
  }

  async publicVehicle(id: string) {
    return publicBase(await this.vehicle(id));
  }

  async priceSource(id: string, tx: Prisma.TransactionClient=this.db) {
    const [price]=await tx.$queryRaw<{
      vehicleId:string;providerId:string;businessId:string|null;dailyPrice:string;
      priceVersionId:string;priceVersion:number;effectiveAt:Date;at:Date;
      pickupLocation:string;vehicleLabel:string;
    }[]>(Prisma.sql`
      SELECT catalog.id AS "vehicleId", v.provider_id AS "providerId", v.business_id AS "businessId",
        catalog.daily_price::text AS "dailyPrice", catalog.price_id AS "priceVersionId",
        vp.version AS "priceVersion", catalog.price_effective_at AS "effectiveAt",
        CURRENT_TIMESTAMP AS "at", catalog.details->>'pickupLocation' AS "pickupLocation",
        concat_ws(' ',catalog.details->>'brand',catalog.details->>'model',catalog.details->>'year') AS "vehicleLabel"
      FROM public_vehicle_catalog catalog
      JOIN vehicle v ON v.id=catalog.id
      JOIN vehicle_price vp ON vp.id=catalog.price_id
      WHERE catalog.id=${id}::uuid
    `);
    if (!price) throw new NotFoundException();
    return price;
  }

  async detail(id: string) {
    const [row] = await this.db.$queryRaw<(CatalogRow & {photo_ids: string[]})[]>(Prisma.sql`
      SELECT ${projection}, ARRAY(
        SELECT m.id FROM vehicle_media m
        WHERE m.vehicle_id = catalog.id AND m.kind = 'PHOTO' AND m.removed_at IS NULL
        ORDER BY m.is_cover DESC, m.position ASC, m.id ASC
      ) AS photo_ids
      FROM public_vehicle_catalog catalog WHERE id = ${id}::uuid
    `);
    if (!row) throw new NotFoundException();
    return {...publicBase(row), provider: publicProvider(row), photoIds: row.photo_ids};
  }

  async photo(id: string, photoId?: string) {
    const media = photoId ? Prisma.sql`m.id = ${photoId}::uuid` : Prisma.sql`m.id = c.cover_id`;
    const [row] = await this.db.$queryRaw<{content: Uint8Array}[]>(Prisma.sql`
      SELECT m.content FROM public_vehicle_catalog c
      JOIN vehicle_media m ON m.vehicle_id = c.id AND ${media}
        AND m.kind = 'PHOTO' AND m.removed_at IS NULL
      WHERE c.id = ${id}::uuid
    `);
    if (!row) throw new NotFoundException();
    return row.content;
  }
}
