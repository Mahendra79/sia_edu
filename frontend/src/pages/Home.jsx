import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  HiOutlineAcademicCap,
  HiOutlineArrowRight,
  HiOutlineBookOpen,
  HiOutlinePlayCircle,
  HiOutlineSparkles,
} from "react-icons/hi2";

import CourseCard from "../components/CourseCard";
import FreeCourseCard from "../components/FreeCourseCard";
import PageTransition from "../components/PageTransition";
import Pagination from "../components/Pagination";
import SearchBar from "../components/SearchBar";
import { SkeletonBlock, SkeletonCardGrid, SkeletonText } from "../components/Skeleton";
import graduationBookImage from "../assets/graduation_book.webp";
import { getCourseImageUrl } from "../data/courseImages";
import { MAIN_COURSE_ID } from "../data/mainCourse";
import { courseDetailsCacheKey, prefetchCourseDetails } from "../data/coursePrefetch";
import { getCached } from "../utils/sessionCache";
import { prefetchLmsPortal } from "../data/lmsPrefetch";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import MainLayout from "../layouts/MainLayout";
import { courseService } from "../services/courseService";
import { useDocumentMeta } from "../hooks/useDocumentMeta";
import { getCourseUrl } from "../utils/courseUrl";

// Module-scoped so it survives Home unmounting/remounting when navigating away and
// back (e.g. opening a course then hitting back) within the same browser session.
const homeCache = {
  catalog: new Map(),
  quickCourses: null,
  continueCourse: null,
  freeCourses: null,
  // Categories that actually have courses, captured from the unfiltered catalog so the
  // topic pills stay put while a filter is active.
  tracks: null,
};

// Popular lessons from the free quantum guide (static pages under /quantum/).
const QUANTUM_LESSON_LINKS = [
  { href: "/quantum/fundamentals/introduction/", label: "What is quantum computing?" },
  { href: "/quantum/fundamentals/qubit/", label: "What is a qubit?" },
  { href: "/quantum/fundamentals/superposition/", label: "Quantum superposition" },
  { href: "/quantum/fundamentals/entanglement/", label: "Quantum entanglement" },
  { href: "/quantum/gates/hadamard-gate/", label: "Hadamard gate" },
  { href: "/quantum/gates/cnot-gate/", label: "CNOT gate" },
  { href: "/quantum/algorithms/grovers-algorithm/", label: "Grover's algorithm" },
  { href: "/quantum/frameworks/qiskit/", label: "Qiskit for beginners" },
];

const FALLBACK_TRACKS =["Data Science", "Machine Learning", "Deep Learning", "Prompt Engineering", "Quantum Computing"].map(
  (name) => ({ id: null, name }),
);

export default function Home() {
  // Keep in step with the defaults in index.html.
  useDocumentMeta({
    title: "SIA Software Innovations | Quantum Computing Course & HDQS",
    description:
      "Learn quantum computing with SIA Software Innovations: an online HDQS quantum course, free interactive lessons, and hdqs_engine, our offline quantum simulator.",
    path: "/",
  });
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { isAuthenticated, isAdmin, user } = useAuth();
  const { addToast } = useToast();
  // The flagship course for the About section, loaded from the database (title and URL are
  // never hardcoded). Uses the same session cache as the course page, which it also warms up.
  const [mainCourse, setMainCourse] = useState(() => getCached(courseDetailsCacheKey(MAIN_COURSE_ID)) || null);
  useEffect(() => {
    if (mainCourse) return undefined;
    let active = true;
    prefetchCourseDetails(MAIN_COURSE_ID).then(() => {
      if (active) setMainCourse(getCached(courseDetailsCacheKey(MAIN_COURSE_ID)) || null);
    });
    return () => {
      active = false;
    };
  }, [mainCourse]);
  const activeCategoryId = searchParams.get("category")?.trim() || "";
  const activeCategoryName = searchParams.get("categoryName")?.trim() || "";
  const initialCatalogKey = `|1|${activeCategoryId}`;
  const cachedCatalog = homeCache.catalog.get(initialCatalogKey);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [courses, setCourses] = useState(() => cachedCatalog?.courses || []);
  const [count, setCount] = useState(() => cachedCatalog?.count || 0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(() => !cachedCatalog);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [tracks, setTracks] = useState(() => homeCache.tracks);
  const [quickCourses, setQuickCourses] = useState(() => homeCache.quickCourses || []);
  const [quickLoading, setQuickLoading] = useState(() => homeCache.quickCourses === null);
  const [continueCourse, setContinueCourse] = useState(() => homeCache.continueCourse);
  const [continueLoading, setContinueLoading] = useState(false);
  const [freeCourses, setFreeCourses] = useState(() => homeCache.freeCourses || []);
  const [freeCoursesLoading, setFreeCoursesLoading] = useState(() => homeCache.freeCourses === null);
  const catalogRef = useRef(null);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timeoutId);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [activeCategoryId]);

  useEffect(() => {
    const controller = new AbortController();
    const cacheKey = `${debouncedSearch}|${page}|${activeCategoryId}`;
    const cached = homeCache.catalog.get(cacheKey);
    if (cached) {
      setCourses(cached.courses);
      setCount(cached.count);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setLoadError(false);

    const fetchCourses = async () => {
      try {
        const response = await courseService.getCourses(
          {
            search: debouncedSearch,
            page,
            ...(activeCategoryId ? { category: activeCategoryId } : {}),
          },
          { signal: controller.signal },
        );
        const results = response.data.results || [];
        const total = response.data.count || 0;
        setCourses(results);
        setCount(total);
        homeCache.catalog.set(cacheKey, { courses: results, count: total });
        if (!debouncedSearch && !activeCategoryId && page === 1) {
          const seen = new Map();
          results.forEach((course) => {
            if (course.category?.id && !seen.has(course.category.id)) {
              seen.set(course.category.id, { id: course.category.id, name: course.category.name });
            }
          });
          if (seen.size) {
            const nextTracks = Array.from(seen.values()).slice(0, 6);
            homeCache.tracks = nextTracks;
            setTracks(nextTracks);
          }
        }
      } catch (requestError) {
        if (requestError?.code === "ERR_CANCELED") {
          return;
        }
        if (!cached) {
          setCourses([]);
          setCount(0);
          setLoadError(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    fetchCourses();
    return () => controller.abort();
  }, [debouncedSearch, page, activeCategoryId, reloadKey]);

  useEffect(() => {
    if (!isAuthenticated || isAdmin) {
      setQuickCourses([]);
      return undefined;
    }

    let cancelled = false;
    if (homeCache.quickCourses === null) {
      setQuickLoading(true);
    }

    const loadQuickCourses = async () => {
      try {
        const response = await courseService.getMyCourses({ page: 1, page_size: 4 });
        const enrolled = (response.data.results || []).filter((item) => item.payment_status === "success");
        if (!cancelled) {
          setQuickCourses(enrolled);
          homeCache.quickCourses = enrolled;
        }
      } catch {
        if (!cancelled && homeCache.quickCourses === null) {
          setQuickCourses([]);
        }
      } finally {
        if (!cancelled) {
          setQuickLoading(false);
        }
      }
    };

    loadQuickCourses();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, isAdmin]);

  useEffect(() => {
    let cancelled = false;
    if (homeCache.freeCourses === null) {
      setFreeCoursesLoading(true);
    }

    const loadFreeCourses = async () => {
      try {
        const response = await courseService.getFreeCourses();
        const results = response.data || [];
        if (!cancelled) {
          setFreeCourses(results);
          homeCache.freeCourses = results;
        }
      } catch {
        if (!cancelled && homeCache.freeCourses === null) {
          setFreeCourses([]);
        }
      } finally {
        if (!cancelled) {
          setFreeCoursesLoading(false);
        }
      }
    };

    loadFreeCourses();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const candidate = quickCourses.find((item) => item.status !== "completed") || quickCourses[0];
    if (!candidate) {
      setContinueCourse(null);
      setContinueLoading(false);
      homeCache.continueCourse = null;
      return undefined;
    }

    let cancelled = false;
    if (!homeCache.continueCourse) {
      setContinueLoading(true);
    }

    const loadContinueCourse = async () => {
      try {
        const overviewResponse = await courseService.getLmsOverview(candidate.course.id);
        if (!cancelled) {
          const next = {
            ...candidate,
            progressPercent: Number(overviewResponse.data?.progress_percent ?? 0),
            completedLessons: Number(overviewResponse.data?.completed_lessons ?? 0),
            totalLessons: Number(overviewResponse.data?.total_lessons ?? 0),
          };
          setContinueCourse(next);
          homeCache.continueCourse = next;
        }
      } catch {
        if (!cancelled) {
          setContinueCourse(null);
          homeCache.continueCourse = null;
        }
      } finally {
        if (!cancelled) {
          setContinueLoading(false);
        }
      }
    };

    loadContinueCourse();
    return () => {
      cancelled = true;
    };
  }, [quickCourses]);

  const learningTracks = tracks?.length ? tracks : FALLBACK_TRACKS;

  const isFiltering = Boolean(debouncedSearch || activeCategoryId);
  const displayName = String(user?.name || user?.username || "").trim().split(/\s+/)[0];

  const clearCategoryFilter = () => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("category");
    nextParams.delete("categoryName");
    setSearchParams(nextParams);
  };

  const handleBuy = (course) => {
    if (course?.is_purchased) {
      navigate(`/user/lms/${course.id}`);
      return;
    }
    if (!isAuthenticated) {
      addToast({ type: "warning", message: "Please login first to continue billing." });
      navigate("/login");
      return;
    }
    navigate(`/billing/${course.id}`);
  };

  const handleOpenCourse = (course) => {
    navigate(getCourseUrl(course));
  };

  const handleTrackClick = (track) => {
    if (!track.id) {
      // No category id known (catalog not loaded yet): fall back to a text search.
      setSearch(track.name);
      return;
    }
    const nextParams = new URLSearchParams(searchParams);
    if (String(track.id) === activeCategoryId) {
      nextParams.delete("category");
      nextParams.delete("categoryName");
    } else {
      nextParams.set("category", String(track.id));
      nextParams.set("categoryName", track.name);
      setSearch("");
    }
    setSearchParams(nextParams);
  };

  const scrollToCatalog = () => {
    catalogRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handlePrimaryAction = () => {
    if (isAuthenticated && !isAdmin) {
      navigate("/user/my-courses");
      return;
    }
    if (isAuthenticated && isAdmin) {
      navigate("/admin/dashboard");
      return;
    }
    navigate("/signup");
  };

  const sidebarExtra =
    isAuthenticated && !isAdmin ? (
      <div className="app-sidebar-courses">
        <div className="app-sidebar-courses-head">
          <span>My Courses</span>
          <Link to="/user/my-courses">View all</Link>
        </div>
        {quickLoading ? (
          <ul className="app-sidebar-course-list" role="status" aria-label="Loading your courses">
            {Array.from({ length: 3 }).map((_, index) => (
              <li key={index}>
                <span className="app-sidebar-course-row">
                  <span className="app-sidebar-course-thumb">
                    <SkeletonBlock width="100%" height="100%" radius="0" />
                  </span>
                  <span className="app-sidebar-course-info">
                    <SkeletonText width="80%" />
                    <SkeletonText width="45%" />
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : quickCourses.length === 0 ? (
          <p className="app-sidebar-courses-empty">No enrolled courses yet.</p>
        ) : (
          <ul className="app-sidebar-course-list">
            {quickCourses.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="app-sidebar-course-row"
                  onClick={() => navigate(`/user/lms/${item.course.id}`)}
                  onMouseEnter={() => prefetchLmsPortal(item.course.id)}
                >
                  <span className="app-sidebar-course-thumb">
                    <img src={getCourseImageUrl(item.course)} alt="" />
                  </span>
                  <span className="app-sidebar-course-info">
                    <strong title={item.course.title}>{item.course.title}</strong>
                    <small>{item.status === "completed" ? "Completed" : "In progress"}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    ) : null;

  return (
    <MainLayout sidebarExtra={sidebarExtra}>
      <PageTransition>
        <section className="home-hero">
          <div className="home-hero-main">
            {isAuthenticated ? (
              <p className="home-greeting home-greeting-auth">
                Welcome back, {displayName || "there"}
                <span aria-hidden="true">👋</span>
              </p>
            ) : (
              <p className="home-greeting">
                <HiOutlineSparkles />
                SIA Software Innovations Private Limited — Access Beyond Limits
              </p>
            )}
            {/* Non-breaking hyphen keeps "In-Demand" together on one line. */}
            <h1>Learn Quantum Computing with HDQS</h1>
            <p className="home-hero-subtitle">
              Online quantum computing courses built on SIA&apos;s Hyper Dimensional Quantum System (HDQS), plus free
              interactive quantum lessons for beginners.
            </p>
            <div className="home-hero-actions">
              <button type="button" className="btn btn-primary btn-icon" onClick={scrollToCatalog}>
                <HiOutlineArrowRight />
                Explore Courses
              </button>
              <button type="button" className="btn btn-outline-accent btn-icon" onClick={handlePrimaryAction}>
                <HiOutlineAcademicCap />
                {isAuthenticated ? "My Courses" : "Get Started"}
              </button>
            </div>
          </div>
          <div className="home-hero-art" aria-hidden="true">
            <span className="home-hero-art-blob" />
            <span className="home-hero-art-icon home-hero-art-icon-cap">
              <img src={graduationBookImage} alt="" />
            </span>
            <span className="home-hero-art-icon home-hero-art-icon-book">
              <HiOutlineBookOpen />
            </span>
            <span className="home-hero-art-icon home-hero-art-icon-spark">
              <HiOutlineSparkles />
            </span>
            <span className="home-hero-art-dot dot-1" />
            <span className="home-hero-art-dot dot-2" />
            <span className="home-hero-art-dot dot-3" />
          </div>
        </section>

        {continueLoading ? (
          <section className="continue-learning">
            <div className="continue-learning-head">
              <h2>Continue Learning</h2>
            </div>
            <article className="continue-learning-card" role="status" aria-label="Loading continue learning">
              <span className="continue-learning-thumb">
                <SkeletonBlock width="100%" height="100%" radius="0" />
              </span>
              <span className="continue-learning-body">
                <SkeletonText width="45%" style={{ height: "1.05rem" }} />
                <SkeletonText width="90%" />
                <SkeletonText width="35%" />
              </span>
              <SkeletonBlock width="170px" height="42px" radius="12px" />
            </article>
          </section>
        ) : continueCourse ? (
          <section className="continue-learning">
            <div className="continue-learning-head">
              <h2>Continue Learning</h2>
              <Link to="/user/my-courses" className="inline-link">
                View all
              </Link>
            </div>
            <article
              className="continue-learning-card"
              onMouseEnter={() => prefetchLmsPortal(continueCourse.course.id)}
            >
              <div className="continue-learning-thumb">
                <img src={getCourseImageUrl(continueCourse.course)} alt="" />
              </div>
              <div className="continue-learning-body">
                <h3>{continueCourse.course.title}</h3>
                <div className="continue-learning-progress-row">
                  <div className="continue-learning-track">
                    <span
                      className="continue-learning-fill"
                      style={{ width: `${continueCourse.progressPercent}%` }}
                    />
                  </div>
                  <strong>{continueCourse.progressPercent}%</strong>
                </div>
                <p>
                  {continueCourse.completedLessons} / {continueCourse.totalLessons} Lessons Completed
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-icon"
                onClick={() => navigate(`/user/lms/${continueCourse.course.id}`)}
              >
                <HiOutlinePlayCircle />
                Continue Learning
              </button>
            </article>
          </section>
        ) : null}

        <section className="home-toolbar">
          <div className="home-track-row">
            {learningTracks.map((track) => {
              const isActive = Boolean(track.id) && String(track.id) === activeCategoryId;
              return (
                <button
                  key={track.id ?? track.name}
                  type="button"
                  className={`home-track-pill ${isActive ? "is-active" : ""}`.trim()}
                  aria-pressed={isActive}
                  onClick={() => handleTrackClick(track)}
                >
                  {track.name}
                </button>
              );
            })}
          </div>
          <SearchBar value={search} onChange={setSearch} />
        </section>

        <section className="catalog-header" ref={catalogRef}>
          <div>
            <div className="catalog-title-row">
              <h2>{isFiltering ? "Search Results" : "Popular Courses"}</h2>
              {!loading && !loadError ? (
                <span className="catalog-badge">
                  {count} {count === 1 ? "course" : "courses"}
                </span>
              ) : null}
            </div>
            <p>
              {isFiltering
                ? "Refine your search or clear filters to browse everything we offer."
                : "Choose from curated tracks designed for knowledge depth and continuous technical skill improvement."}
            </p>
            <div className="inline-controls">
              {activeCategoryId ? (
                <button type="button" className="catalog-filter-chip" onClick={clearCategoryFilter}>
                  Category: {activeCategoryName || "Selected Category"} (clear)
                </button>
              ) : null}
              {debouncedSearch ? (
                <button type="button" className="catalog-filter-chip" onClick={() => setSearch("")}>
                  Search: &quot;{debouncedSearch}&quot; (clear)
                </button>
              ) : null}
            </div>
          </div>
        </section>

        {loading ? (
          <SkeletonCardGrid count={8} />
        ) : (
          <>
            <section className="course-grid">
              {courses.map((course) => (
                <CourseCard
                  key={course.id}
                  course={course}
                  searchQuery={debouncedSearch}
                  onBuy={handleBuy}
                  onOpen={handleOpenCourse}
                  onHoverPrefetch={(hoveredCourse) => prefetchCourseDetails(hoveredCourse.id)}
                />
              ))}
            </section>
            {loadError ? (
              <div className="catalog-error" role="alert">
                <p>We couldn&apos;t load courses right now. Check your connection and try again.</p>
                <button type="button" className="btn btn-primary" onClick={() => setReloadKey((key) => key + 1)}>
                  Try again
                </button>
              </div>
            ) : courses.length === 0 ? (
              <p className="empty-state">
                {isFiltering ? "No courses match your filters. Try a broader keyword or clear the filters." : "No courses are available yet."}
              </p>
            ) : null}
            <Pagination count={count} currentPage={page} onPageChange={setPage} />
          </>
        )}

        {freeCoursesLoading ? (
          <>
            <section className="catalog-header free-courses-header">
              <div>
                <h2>Free Courses</h2>
              </div>
            </section>
            <SkeletonCardGrid count={4} />
          </>
        ) : (
          freeCourses.length > 0 && (
            <>
              <section className="catalog-header free-courses-header">
                <div>
                  <h2>Free Courses</h2>
                </div>
              </section>
              <section className="course-grid">
                {freeCourses.map((freeCourse) => (
                  <FreeCourseCard key={freeCourse.id} freeCourse={freeCourse} />
                ))}
              </section>
            </>
          )
        )}

        {/* Plain <a> links: /quantum/ pages are static files outside the React app. */}
        <section className="home-quantum" aria-labelledby="home-quantum-title">
          <div className="home-quantum-intro">
            <h2 id="home-quantum-title">Free quantum computing lessons</h2>
            <p>
              Learn quantum computing for free with SIA&apos;s interactive guide: 98 lessons on qubits, superposition,
              entanglement, quantum gates, circuits and algorithms like Grover&apos;s, with visuals you can play with.
              The coding lessons use <a href="/quantum/hdqs-engine/">hdqs_engine</a>, the offline quantum simulator in
              our <code>sia-script</code> Python package.
            </p>
            <div className="home-quantum-actions">
              <a className="btn btn-primary" href="/quantum/">
                Browse all quantum lessons
              </a>
              <a className="btn btn-outline-accent" href="/quantum/hdqs-engine/">
                What is hdqs_engine?
              </a>
            </div>
          </div>
          <ul className="home-quantum-links">
            {QUANTUM_LESSON_LINKS.map((lesson) => (
              <li key={lesson.href}>
                <a href={lesson.href}>{lesson.label}</a>
              </li>
            ))}
          </ul>
        </section>

        <section className="home-about" aria-labelledby="home-about-title">
          <h2 id="home-about-title">About SIA Education</h2>
          <p>
            SIA Education is the learning platform of SIA Software Innovations Private Limited. We build HDQS, the Hyper
            Dimensional Quantum System, and <code>sia-script</code>, a Python library whose{" "}
            <a href="/quantum/hdqs-engine/">hdqs_engine</a> simulator runs quantum circuits offline on your own computer.
            Our flagship quantum course
            {mainCourse ? (
              <>
                , <Link to={getCourseUrl(mainCourse)}>{mainCourse.title}</Link>,
              </>
            ) : null}{" "}
            teaches quantum computing hands-on on the HDQS platform, from foundations to circuits, algorithms and hybrid
            optimisation.
          </p>
        </section>
      </PageTransition>
    </MainLayout>
  );
}
