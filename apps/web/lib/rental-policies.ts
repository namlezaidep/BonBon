export const policyLabels: Record<string,string> = {
  RENTER:'Điều kiện người thuê',DOCUMENTS:'Giấy tờ',PICKUP:'Nhận xe',RETURN:'Trả xe',
  FUEL:'Nhiên liệu',CLEANING:'Vệ sinh',MILEAGE:'Quãng đường',USE:'Sử dụng xe',
  SURCHARGE:'Phụ phí',CANCELLATION:'Hủy thuê',LATE_RETURN:'Trả xe trễ',
  INCIDENT:'Sự cố',INSURANCE:'Bảo hiểm',DAMAGE:'Thiệt hại',
};

export type PublicPolicy = {
  policyId: string; policyVersionId: string; category: string; content: string;
  version: number; source: 'PLATFORM' | 'PROVIDER';
};
