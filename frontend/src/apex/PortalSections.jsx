import { Link } from "react-router-dom";
import { ArrowUpRight, Check, Clock, Lock } from "lucide-react";

import { formatClock, formatDateTime, plural } from "./apexUtils";
import EmptyState from "./EmptyState";
import ScoreRing from "./ScoreRing";

// The server records the opening while it serves the new tab; this gives it time to finish.
const OPEN_RECORDED_MS = 1500;

function ExploreCard({ explore, hasTeam, onOpened }) {
  const body = (
    <>
      <h3>{explore.title}</h3>
      {explore.description ? <p>{explore.description}</p> : null}
    </>
  );
  if (!explore.available) {
    return (
      <div className="ax-explore is-locked">
        {body}
        <span className="ax-explore-state">
          {explore.opens_at ? <Clock size={18} aria-hidden="true" /> : <Lock size={18} aria-hidden="true" />}
          {explore.opens_at
            ? `Opens ${formatDateTime(explore.opens_at)}`
            : hasTeam
              ? "Opens when your team has a leader"
              : "Opens when your team is formed"}
        </span>
      </div>
    );
  }
  return (
    <a
      className={`ax-explore ${explore.opened ? "is-opened" : ""}`.trim()}
      href={explore.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => window.setTimeout(onOpened, OPEN_RECORDED_MS)}
    >
      {body}
      <span className="ax-explore-state">
        {explore.opened ? (
          <>
            <Check size={20} strokeWidth={3} aria-hidden="true" /> Read
          </>
        ) : (
          <>
            Open in new tab <ArrowUpRight size={18} aria-hidden="true" />
          </>
        )}
      </span>
    </a>
  );
}

export function ExploreSection({ explores, hasTeam, onOpened }) {
  const opened = explores.filter((explore) => explore.opened).length;
  return (
    <section className="ax-section">
      <h2>Explore</h2>
      {explores.length ? (
        <>
          <p className="ax-muted">
            {opened === explores.length
              ? "You have read everything. Challenges are unlocked."
              : "Open every page to unlock Challenges."}
          </p>
          <div
            className="ax-progress"
            role="progressbar"
            aria-label="Explores read"
            aria-valuemin={0}
            aria-valuemax={explores.length}
            aria-valuenow={opened}
          >
            <span style={{ transform: `scaleX(${opened / explores.length})` }} />
          </div>
          <ul className="ax-explores">
            {explores.map((explore) => (
              <li key={explore.id}>
                <ExploreCard explore={explore} hasTeam={hasTeam} onOpened={onOpened} />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <EmptyState title="Nothing to explore yet" text="Pages will appear here once they are assigned to you." />
      )}
    </section>
  );
}

function ChallengeCard({ challenge }) {
  const { attempt } = challenge;
  if (!challenge.playable) {
    return (
      <li>
        <h3>{challenge.title}</h3>
        {challenge.description ? <p>{challenge.description}</p> : null}
      </li>
    );
  }
  const path = `/apex-quantum/challenge/${challenge.id}`;
  return (
    <li className="is-playable">
      <div>
        <h3>{challenge.title}</h3>
        {challenge.description ? <p>{challenge.description}</p> : null}
        <div className="ax-quiz-facts">
          <strong>{challenge.duration_minutes}</strong> min
          <i aria-hidden="true" />
          <strong>{challenge.task_count}</strong> targets
          {attempt?.finished ? (
            <>
              <i aria-hidden="true" />
              solved in <strong>{formatClock(attempt.time_seconds)}</strong>
            </>
          ) : null}
        </div>
        <Link className={`ax-btn ${attempt?.finished ? "ax-btn-line" : "ax-btn-flame ax-btn-lg"}`} to={path}>
          {attempt?.finished ? "View result" : attempt ? "Resume challenge" : "Open challenge"}
        </Link>
      </div>
      {attempt?.finished ? <ScoreRing score={attempt.solved} total={attempt.total} /> : null}
    </li>
  );
}

export function ChallengesSection({ challenges, explores, onGoExplore }) {
  if (!challenges.unlocked) {
    const left = explores.filter((explore) => !explore.opened).length;
    return (
      <section className="ax-section">
        <div className="ax-locked">
          <Lock size={68} strokeWidth={1.8} aria-hidden="true" />
          <h2>Challenges are locked</h2>
          <p>
            {left
              ? `Open ${plural(left, "more explore page")} to unlock them.`
              : "They unlock after you open every explore page. None have been assigned to you yet."}
          </p>
          <button type="button" className="ax-btn ax-btn-flame" onClick={onGoExplore}>
            Go to Explore
          </button>
        </div>
      </section>
    );
  }
  return (
    <section className="ax-section">
      <h2>Challenges</h2>
      {challenges.items.length ? (
        <ul className="ax-challenges">
          {challenges.items.map((challenge) => (
            <ChallengeCard key={challenge.id} challenge={challenge} />
          ))}
        </ul>
      ) : (
        <EmptyState title="No challenges yet" text="You have unlocked this area. Challenges will appear here." />
      )}
    </section>
  );
}

export function TeamSection({ team }) {
  if (!team) {
    return (
      <section className="ax-section">
        <h2>My team</h2>
        <EmptyState title="Your team is not formed yet" text="You will see it here once the organizers assign you." />
      </section>
    );
  }
  return (
    <section className="ax-section">
      <h2>{team.name}</h2>
      <p className="ax-muted">
        {plural(team.size, "member")}, {team.leader ? `led by ${team.leader}` : "leader not chosen yet"}
      </p>
      {team.members ? (
        <ul className="ax-members">
          {team.members.map((member) => (
            <li key={member.id} className={member.is_leader ? "is-leader" : ""}>
              <div>
                <strong>{member.full_name}</strong>
                <p className="ax-muted">
                  {[member.designation, member.qualification, member.organization].filter(Boolean).join(", ")}
                </p>
              </div>
              <dl>
                <div>
                  <dt>Explores opened</dt>
                  <dd>
                    {member.explores_opened} of {member.explores_total}
                  </dd>
                </div>
                <div>
                  <dt>Quizzes taken</dt>
                  <dd>
                    {member.quizzes_taken} of {member.quizzes_total}
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
