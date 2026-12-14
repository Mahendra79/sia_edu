import { useEffect, useState } from "react";

import { SkeletonBlock, SkeletonText } from "../components/Skeleton";

const SLOW_MS = 7000;

// The server sleeps when nobody uses it, and the first visit waits for it to start.
function SlowNote() {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setIsSlow(true), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <p className="ax-slow" role="status">
      {isSlow ? "Starting the server. This can take up to a minute." : <span className="ax-sr">Loading</span>}
    </p>
  );
}

const times = (count, render) => Array.from({ length: count }, (_, index) => render(index));

export function LandingSkeleton() {
  return (
    <div className="ax-skeleton">
      <SkeletonBlock width="min(420px, 80%)" height="clamp(2.9rem, 6.6vw, 6rem)" radius="14px" />
      <SkeletonText width="min(380px, 90%)" />
      <SkeletonText width="min(280px, 70%)" />
      <div className="ax-skeleton-row">
        <SkeletonBlock width="150px" height="120px" radius="14px" />
        <SkeletonBlock width="150px" height="120px" radius="14px" />
      </div>
      <SkeletonBlock width="190px" height="54px" radius="12px" />
      <SlowNote />
    </div>
  );
}

export function PortalSkeleton() {
  return (
    <div className="ax ax-portal">
      <header className="ax-banner">
        <div className="ax-skeleton ax-skeleton-banner">
          <SkeletonText width="70px" />
          <SkeletonBlock width="min(460px, 90%)" height="clamp(2rem, 4.4vw, 3.6rem)" radius="12px" />
          <SkeletonText width="min(300px, 70%)" />
        </div>
      </header>
      <div className="ax-sections">
        {times(4, (index) => (
          <div className="ax-skeleton-section" key={index}>
            <SkeletonText width="70%" style={{ height: "1.1rem" }} />
            <SkeletonText width="45%" />
          </div>
        ))}
      </div>
      <div className="ax-skeleton ax-skeleton-body">
        <div className="ax-skeleton-row">
          {times(5, (index) => (
            <SkeletonBlock key={index} width="84px" height="96px" radius="14px" />
          ))}
        </div>
        <SkeletonBlock width="160px" height="2.2rem" radius="10px" />
        <SkeletonBlock height="190px" radius="16px" />
        <SlowNote />
      </div>
    </div>
  );
}

// Inside the dark full-page quiz and challenge screens.
export function StageSkeleton({ className = "ax-intro" }) {
  return (
    <section className={className}>
      <div className="ax-skeleton ax-skeleton-stage">
        <SkeletonBlock width="112px" height="112px" radius="20px" />
        <SkeletonBlock width="75%" height="3rem" radius="12px" />
        <SkeletonText width="40%" />
        {times(4, (index) => (
          <SkeletonText key={index} width={index === 3 ? "55%" : "95%"} />
        ))}
        <SkeletonBlock width="150px" height="50px" radius="12px" />
        <SlowNote />
      </div>
    </section>
  );
}
