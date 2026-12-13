// Fetches the flagship course from the database (course API) for the build scripts, so its title
// and URL are never hardcoded. The URL comes from the same getCourseUrl the React app uses.
import { MAIN_COURSE_ID } from "../../src/data/mainCourse.js";
import { getCourseUrl } from "../../src/utils/courseUrl.js";

export const API_BASE_URL = (process.env.VITE_API_BASE_URL || "https://sia-edu-backend.onrender.com/api").replace(/\/$/, "");

export async function fetchMainCourse() {
  const url = `${API_BASE_URL}/courses/${MAIN_COURSE_ID}/`;
  let lastError;
  // The API host can be slow to wake up, so allow a couple of retries.
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(`course API returned ${response.status}`);
      const course = await response.json();
      if (!course?.id || !course?.title) throw new Error("course API returned no course");
      return { ...course, path: getCourseUrl(course) };
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`could not load course ${MAIN_COURSE_ID} from ${url} (${lastError?.message})`);
}
