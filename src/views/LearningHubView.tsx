import { SECTION_ART } from "../core/constants";
import { ensureAllCourseIndexes } from "../core/loader";
import { hooks, state } from "../core/store";
import { Icon } from "../components/Icon";

const LEARNING_TILES = [
  { key: "comprehensive", title: "Deep", art: SECTION_ART.comprehensive },
  { key: "micro", title: "Flash", art: SECTION_ART.micro }
] as const;

export function LearningHubView() {
  const goHub = () => {
    state.view = "hub";
    hooks.render(true, true);
  };

  const openMode = async (mode: "comprehensive" | "micro") => {
    await ensureAllCourseIndexes();
    state.selectedCourseId = null;
    state.expandedUnitId = null;
    state.view = mode;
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
          Learning
        </span>
      </div>

      <div className="view-header-bar">
        <div className="view-header-start">
          <button type="button" className="btn btn-sm" onClick={goHub}>
            <Icon name="arrowRight" className="ico-slot-xs" />
            <span>بازگشت</span>
          </button>
          <h1 className="view-title" dir="ltr">
            Learning
          </h1>
        </div>
      </div>

      <section className="learning-square-grid" aria-label="بخش‌های یادگیری">
        {LEARNING_TILES.map((t) => (
          <button
            key={t.key}
            type="button"
            className="hub-sq-tile"
            onClick={() => void openMode(t.key)}
          >
            <span className="hub-sq-art">
              <img src={t.art} alt="" width="112" height="112" loading="lazy" decoding="async" />
            </span>
            <span className="hub-sq-title" dir="ltr">
              {t.title}
            </span>
          </button>
        ))}
      </section>
    </>
  );
}
