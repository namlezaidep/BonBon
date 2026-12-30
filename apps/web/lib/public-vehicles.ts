export type QueryValues = Record<string, string | string[] | undefined>;
export type Availability = 'AVAILABLE' | 'UNAVAILABLE' | 'UNKNOWN';

export type VehicleDetails = {
  brand: string; model: string; year: number; category: string; seats: number;
  color: string; fuel: string; transmission: string; pickupLocation: string;
  trimName?: string; condition?: string; features?: string[];
  handoverRules?: string; usageLimits?: string;
};

export type PublicVehicle = {
  id: string; details: VehicleDetails; coverId: string;
  price: {dailyPrice: string}; provider: {type: 'C2C' | 'B2C'; name: string | null};
  photoIds: string[]; availability?: Availability | null;
};

export const vehicleTitle = (details: VehicleDetails) =>
  [details.brand, details.model, details.trimName].filter(Boolean).join(' ');

export const priceLabel = (price: string) => BigInt(price).toLocaleString('vi-VN') + ' ₫/ngày';

export function providerLabel(type: PublicVehicle['provider']['type']) {
  return type === 'C2C' ? 'Cá nhân (C2C)' : 'Doanh nghiệp (B2C)';
}

export function availabilityLabel(status: Availability) {
  return {
    AVAILABLE: 'Còn xe tại thời điểm tra cứu',
    UNAVAILABLE: 'Xe không còn trống trong khoảng ngày này',
    UNKNOWN: 'Chưa thể xác minh lịch thuê',
  }[status];
}

export function searchValue(values: QueryValues, key: string) {
  const value = values[key];
  return typeof value === 'string' ? value : '';
}

export function searchQuery(values: QueryValues) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    for (const entry of Array.isArray(value) ? value : [value]) {
      if (entry?.trim()) params.append(key, entry.trim());
    }
  }
  return params;
}
