type DocumentKind='CCCD'|'GPLX';
type ReviewState='DRAFT'|'SUBMITTED'|'UNDER_REVIEW'|'APPROVED'|'REJECTED'|'REVOKED';
type Review={kind:DocumentKind;version:number;status:ReviewState;validUntil:Date|null};

const nextStates:Record<ReviewState,readonly ReviewState[]>={
 DRAFT:['SUBMITTED'],
 SUBMITTED:['UNDER_REVIEW'],
 UNDER_REVIEW:['APPROVED','REJECTED'],
 APPROVED:['REVOKED'],
 REJECTED:[],
 REVOKED:[],
};

// Resubmission creates a new review version. This policy has no upload or reviewer route.
export function canMoveReview(from:ReviewState,to:ReviewState) {
 return nextStates[from].includes(to);
}

export function hasCurrentDriverDocuments(records:readonly Review[],now:Date) {
 const latest=new Map<DocumentKind,Review>();
 for(const record of records) {
  const previous=latest.get(record.kind);
  if(!previous||previous.version<record.version) latest.set(record.kind,record);
 }
 return (['CCCD','GPLX'] as const).every(kind=>{
  const review=latest.get(kind);
  return review?.status==='APPROVED'&&review.validUntil!==null&&review.validUntil>now;
 });
}
