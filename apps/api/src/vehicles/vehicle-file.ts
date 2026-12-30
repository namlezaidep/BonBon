import {BadRequestException} from '@nestjs/common';
import sharp from 'sharp';

export const FILE_LIMIT = 4*1024*1024;
const formats = new Map([['jpeg','image/jpeg'],['png','image/png'],['webp','image/webp']]);
export type UploadedVehicleFile = {buffer:Buffer; mimetype:string; originalname?:string};

export async function normalizeVehicleFile(file:UploadedVehicleFile|undefined) {
  if (!file?.buffer.length || file.buffer.length>FILE_LIMIT || ![...formats.values()].includes(file.mimetype)) throw new BadRequestException();
  const b=file.buffer;
  const signature = b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) ? 'png'
    : b[0]===255 && b[1]===216 && b[2]===255 ? 'jpeg'
    : b.toString('ascii',0,4)==='RIFF' && b.toString('ascii',8,12)==='WEBP' ? 'webp' : null;
  if (!signature || formats.get(signature)!==file.mimetype) throw new BadRequestException();
  try {
    const image=sharp(b,{limitInputPixels:16_000_000,failOn:'warning'});
    const metadata=await image.metadata();
    if (metadata.format!==signature || (metadata.pages??1)!==1) throw Error('Unsupported image');
    const content=await image.autoOrient().resize({width:2200,height:2200,fit:'inside',withoutEnlargement:true}).png().toBuffer();
    if (content.length>FILE_LIMIT) throw Error('Output limit');
    return content;
  } catch {
    throw new BadRequestException();
  }
}
