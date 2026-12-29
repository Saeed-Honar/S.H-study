import { PRACTICE_RESOURCES } from "../core/constants";
import { fetchBookIndex } from "../core/loader";
import { hooks, state } from "../core/store";
import { Icon } from "../components/Icon";

export function PracticeHubView() {
  const goHub = () => {
    state.view = "hub";
    hooks.render(true, true);
  };

  const openBook = async (bookId: string) => {
    await fetchBookIndex(bookId);
    state.activeBookId = bookId;
    state.openParts.clear();
    state.openPartsInitialized = false;
    state.roadmapFilter = "all";
    state.view = "roadmap";
    hooks.render(true, true);
  };

  return (
    <>
      <div className="breadcrumb-row">
        <button type="button" className="crumb-btn" onClick={goHub}>
          صفحه اصلی
        </button>
        <span>/</span>
        <span className="crumb-current" dir="ltr">
          M.D
        </span>
      </div>

      <div className="view-header-bar">
        <div className="view-header-start">
          <button type="button" className="btn btn-sm" onClick={goHub}>
            <Icon name="arrowRight" className="ico-slot-xs" />
            <span>بازگشت</span>
          </button>
          <h1 className="view-title" dir="ltr">
            M.D
          </h1>
        </div>
      </div>

      <div className="subjects-grid" style={{ maxWidth: 680 }}>
        {PRACTICE_RESOURCES.map((book) => {
          const idx = book.id === "mcgee" ? state.index : state.bookIndexCache.get(book.id);
          const allMicros = (idx?.parts || []).flatMap((p) =>
            (p.chapters || []).flatMap((ch) => ch.micro_titles || [])
          );
          const chCount = idx
            ? (idx.parts || []).reduce((acc, p) => acc + (p.chapters?.length || 0), 0)
            : 0;
          const done = allMicros.filter((m) => Boolean(state.profile?.completed?.[m.id])).length;
          const pct = allMicros.length > 0 ? Math.round((done / allMicros.length) * 100) : 0;
          return (
            <button
              key={book.id}
              type="button"
              className="subject-card"
              onClick={() => void openBook(book.id)}
            >
              <span className="subject-card-art">
                <img src={book.art} alt="" width="72" height="72" loading="lazy" decoding="async" />
              </span>
              <span className="subject-card-title" dir="ltr">
                {book.titleFa}
              </span>
              {chCount > 0 && (
                <span className="subject-card-badge">
                  <bdi dir="ltr">{chCount}</bdi> فصل{pct > 0 ? ` · ${pct}%` : ""}
                </span>
              )}
              {allMicros.length > 0 && (
                <span style={{ width: "80%", height: 4, borderRadius: 99, background: "var(--bg-elev)", overflow: "hidden", marginTop: 4 }}>
                  <span style={{ display: "block", height: "100%", width: `${pct}%`, background: "var(--ok)", borderRadius: 99 }} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}
