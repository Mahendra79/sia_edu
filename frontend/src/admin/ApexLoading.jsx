import { SkeletonBlock, SkeletonText } from "../components/Skeleton";
import { useSlowServer } from "../apex/useSlowServer";

const times = (count, render) => Array.from({ length: count }, (_, index) => render(index));

// Grey shapes in the place of what is coming, so the page does not jump when it arrives.
const SHAPES = {
  list: () =>
    times(4, (index) => (
      <div className="apex-loading-row" key={index}>
        <div>
          <SkeletonText width="min(260px, 70%)" style={{ height: "1.05rem" }} />
          <SkeletonText width="min(380px, 90%)" />
        </div>
        <SkeletonBlock width="96px" height="38px" radius="10px" />
      </div>
    )),
  table: () =>
    times(7, (index) => (
      <div className="apex-loading-cells" key={index}>
        {times(4, (cell) => (
          <SkeletonText key={cell} width={cell ? "60%" : "85%"} />
        ))}
      </div>
    )),
  form: () => (
    <div className="apex-admin-row">
      {times(4, (index) => (
        <div key={index}>
          <SkeletonText width="90px" />
          <SkeletonBlock height="46px" radius="12px" />
        </div>
      ))}
    </div>
  ),
  switch: () => (
    <div className="apex-loading-row">
      <div>
        <SkeletonText width="180px" style={{ height: "1.3rem" }} />
        <SkeletonText width="min(380px, 90%)" />
      </div>
      <SkeletonBlock width="52px" height="30px" radius="15px" />
    </div>
  ),
  board: () => (
    <div className="apex-board">
      {times(6, (index) => (
        <div className="apex-team" key={index}>
          <SkeletonText width="55%" style={{ height: "1.1rem" }} />
          {times(4, (row) => (
            <SkeletonBlock key={row} height="46px" radius="10px" />
          ))}
        </div>
      ))}
    </div>
  ),
};

function Waiting({ shape }) {
  const isSlow = useSlowServer();
  return (
    <div className="apex-loading" role="status" aria-label="Loading">
      {isSlow ? <p className="meta-note">Starting the server. This can take up to a minute.</p> : null}
      <div aria-hidden="true">{SHAPES[shape]()}</div>
    </div>
  );
}

// Stands in for a list until it has loaded. With `panel` it brings its own card.
export default function ApexLoading({ shape = "list", panel = false, error, onRetry }) {
  const content = error ? (
    <div className="apex-load-error" role="alert">
      <p>{error}</p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        Try again
      </button>
    </div>
  ) : (
    <Waiting shape={shape} />
  );
  return panel ? <section className="panel-card">{content}</section> : content;
}
