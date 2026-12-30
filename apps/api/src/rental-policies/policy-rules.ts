export const policyCategories = [
  'RENTER','DOCUMENTS','PICKUP','RETURN','FUEL','CLEANING','MILEAGE','USE','SURCHARGE',
  'CANCELLATION','LATE_RETURN','INCIDENT','INSURANCE','DAMAGE',
] as const;
export type PolicyCategory = typeof policyCategories[number];

export const operationalClauses: Partial<Record<PolicyCategory, string>> = {
  PICKUP: 'Điểm nhận xe theo địa điểm công bố trong hồ sơ xe.',
  RETURN: 'Trao đổi với nhà cung cấp về điểm trả xe trước khi nhận xe.',
  FUEL: 'Kiểm tra và ghi nhận mức nhiên liệu khi nhận và trả xe.',
  CLEANING: 'Ghi nhận tình trạng vệ sinh khi nhận và trả xe.',
  INCIDENT: 'Thông báo cho BonBon và nhà cung cấp khi phát sinh sự cố.',
};

export function approvalRequirement(category: PolicyCategory, content: string) {
  if (operationalClauses[category] === content) return null;
  return ['RENTER','DOCUMENTS','INSURANCE','DAMAGE','INCIDENT','USE'].includes(category)
    ? 'LEGAL_REVIEW_REQUIRED' : 'OWNER_APPROVAL_REQUIRED';
}
