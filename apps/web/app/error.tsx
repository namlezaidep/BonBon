'use client';
import {Button} from '@/components/ui/button';
export default function ErrorBoundary({reset}:{error:Error;reset:()=>void}){return <main className="mx-auto max-w-3xl px-6 py-16"><h1 className="text-xl font-semibold">Không thể tải trang</h1><p className="my-4">Kiểm tra môi trường phát triển và thử lại.</p><Button onClick={reset}>Thử lại</Button></main>;}
