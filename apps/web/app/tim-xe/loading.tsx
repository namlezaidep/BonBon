export default function SearchLoading() {
  return <main className="catalog-shell" aria-busy="true">
    <h1>Tìm xe tự lái</h1>
    <p role="status">Đang tải danh sách xe…</p>
    <div className="catalog-cards" aria-hidden="true">
      <div className="catalog-skeleton"/><div className="catalog-skeleton"/><div className="catalog-skeleton"/>
    </div>
  </main>;
}
