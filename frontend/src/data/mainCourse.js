// The flagship course. SEO work (titles, structured data, links from the quantum lessons and
// the hdqs_engine page) targets this course only; the other catalog courses are placeholders.
//
// Only the id lives in code. The title, URL, description and image come from the database
// (the React app loads the course at runtime; the build scripts fetch it), so renaming the
// course in the admin panel needs no code change.
export const MAIN_COURSE_ID = 52;

// Search-result title for the course page, built from the course's current title.
export const mainCourseSeoTitle = (title) => `${title} | Online Quantum Course`;

export const MAIN_COURSE_SEO_DESCRIPTION =
  "Online quantum computing course from SIA Software Innovations on the Hyper Dimensional Quantum System (HDQS): foundations, circuits, algorithms and hybrid optimisation.";

export const isMainCourse = (course) => Number(course?.id) === MAIN_COURSE_ID;
