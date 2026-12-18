import api, { WAKE_TIMEOUT_MS } from "./api";

const UPLOAD_TIMEOUT_MS = 5 * 60 * 1000;

export const apexService = {
  getProgram() {
    return api.get("/apex/program/", { timeout: WAKE_TIMEOUT_MS });
  },
  register(payload) {
    return api.post("/apex/register/", payload);
  },
  getPortal() {
    return api.get("/apex/portal/", { timeout: WAKE_TIMEOUT_MS });
  },
  getQuiz(quizId) {
    return api.get(`/apex/quizzes/${quizId}/`, { timeout: WAKE_TIMEOUT_MS });
  },
  startQuiz(quizId) {
    return api.post(`/apex/quizzes/${quizId}/`, undefined, { timeout: WAKE_TIMEOUT_MS });
  },
  saveAnswers(attemptId, answers, leaveCount) {
    return api.put(`/apex/attempts/${attemptId}/`, { answers, leave_count: leaveCount }, { timeout: WAKE_TIMEOUT_MS });
  },
  submitQuiz(attemptId, answers, leaveCount) {
    return api.post(`/apex/attempts/${attemptId}/`, { answers, leave_count: leaveCount }, { timeout: WAKE_TIMEOUT_MS });
  },
  // Admin trial runs: any quiz, published or not, graded but never saved.
  getQuizTrial(quizId) {
    return api.get(`/apex/admin/quizzes/${quizId}/try/`, { timeout: WAKE_TIMEOUT_MS });
  },
  startQuizTrial(quizId) {
    return api.post(`/apex/admin/quizzes/${quizId}/try/`, undefined, { timeout: WAKE_TIMEOUT_MS });
  },
  submitQuizTrial(quizId, token, answers) {
    return api.post(`/apex/admin/quizzes/${quizId}/try/`, { token, answers }, { timeout: WAKE_TIMEOUT_MS });
  },

  getResearchIdea() {
    return api.get("/apex/research-idea/", { timeout: WAKE_TIMEOUT_MS });
  },
  saveResearchIdea(formData, onUploadProgress) {
    return api.post("/apex/research-idea/", formData, { timeout: UPLOAD_TIMEOUT_MS, onUploadProgress });
  },
  getCapstone() {
    return api.get("/apex/capstone/", { timeout: WAKE_TIMEOUT_MS });
  },
  saveCapstone(payload) {
    return api.patch("/apex/capstone/", payload);
  },
  submitCapstone() {
    return api.post("/apex/capstone/");
  },
  uploadCapstoneFile(kind, file, onUploadProgress) {
    const payload = new FormData();
    payload.append("file", file);
    return api.post(`/apex/capstone/files/${kind}/`, payload, { timeout: UPLOAD_TIMEOUT_MS, onUploadProgress });
  },
  deleteCapstoneFile(kind) {
    return api.delete(`/apex/capstone/files/${kind}/`);
  },

  getChallenge(id) {
    return api.get(`/apex/challenges/${id}/`, { timeout: WAKE_TIMEOUT_MS });
  },
  startChallenge(id) {
    return api.post(`/apex/challenges/${id}/`, undefined, { timeout: WAKE_TIMEOUT_MS });
  },
  playChallenge(attemptId, payload) {
    return api.post(`/apex/challenge-attempts/${attemptId}/`, payload);
  },
  playDuel(challengeId, payload) {
    return api.post(`/apex/challenges/${challengeId}/duel/`, payload, { timeout: WAKE_TIMEOUT_MS });
  },
  duelComputer(attemptId) {
    return api.post(`/apex/admin/challenge-attempts/${attemptId}/computer/`);
  },

  updateProgram(payload) {
    return api.patch("/apex/admin/program/", payload);
  },
  getRegistrations() {
    return api.get("/apex/admin/registrations/", { timeout: WAKE_TIMEOUT_MS });
  },
  deleteRegistration(id) {
    return api.delete(`/apex/admin/registrations/${id}/`);
  },
  updateRegistration(id, payload) {
    return api.patch(`/apex/admin/registrations/${id}/`, payload);
  },
  getTeams() {
    return api.get("/apex/admin/teams/", { timeout: WAKE_TIMEOUT_MS });
  },
  saveTeam(id, payload) {
    return id ? api.patch(`/apex/admin/teams/${id}/`, payload) : api.post("/apex/admin/teams/", payload);
  },
  deleteTeam(id) {
    return api.delete(`/apex/admin/teams/${id}/`);
  },
  autoFormTeams(payload) {
    return api.post("/apex/admin/teams/auto/", payload);
  },
  getExplores() {
    return api.get("/apex/admin/explores/", { timeout: WAKE_TIMEOUT_MS });
  },
  createExplore(formData) {
    return api.post("/apex/admin/explores/", formData, { timeout: UPLOAD_TIMEOUT_MS });
  },
  updateExplore(id, payload) {
    return api.patch(`/apex/admin/explores/${id}/`, payload);
  },
  deleteExplore(id) {
    return api.delete(`/apex/admin/explores/${id}/`);
  },
  getChallenges() {
    return api.get("/apex/admin/challenges/", { timeout: WAKE_TIMEOUT_MS });
  },
  saveChallenge(id, payload) {
    return id ? api.patch(`/apex/admin/challenges/${id}/`, payload) : api.post("/apex/admin/challenges/", payload);
  },
  getChallengeResults(id) {
    return api.get(`/apex/admin/challenges/${id}/results/`, { timeout: WAKE_TIMEOUT_MS });
  },
  resetChallengeAttempt(id) {
    return api.delete(`/apex/admin/challenge-attempts/${id}/`);
  },
  deleteChallenge(id) {
    return api.delete(`/apex/admin/challenges/${id}/`);
  },
  getAdminQuizzes() {
    return api.get("/apex/admin/quizzes/", { timeout: WAKE_TIMEOUT_MS });
  },
  saveQuiz(id, payload) {
    return id ? api.patch(`/apex/admin/quizzes/${id}/`, payload) : api.post("/apex/admin/quizzes/", payload);
  },
  deleteQuiz(id) {
    return api.delete(`/apex/admin/quizzes/${id}/`);
  },
  getQuizResults(id) {
    return api.get(`/apex/admin/quizzes/${id}/results/`, { timeout: WAKE_TIMEOUT_MS });
  },
  resetAttempt(id) {
    return api.delete(`/apex/admin/attempts/${id}/`);
  },
  getAdminResearchIdeas() {
    return api.get("/apex/admin/research-ideas/", { timeout: WAKE_TIMEOUT_MS });
  },
  saveResearchSettings(payload) {
    return api.patch("/apex/admin/research-ideas/", payload);
  },
  deleteResearchIdea(id) {
    return api.delete(`/apex/admin/research-ideas/${id}/`);
  },
  getAdminCapstone() {
    return api.get("/apex/admin/capstone/", { timeout: WAKE_TIMEOUT_MS });
  },
  saveCapstoneSettings(payload) {
    return api.patch("/apex/admin/capstone/", payload);
  },
  setCapstoneUnlocked(teamId, unlocked) {
    return api.patch(`/apex/admin/capstone/teams/${teamId}/`, { unlocked });
  },
  setCapstoneSubmitter(registrationId, canSubmit) {
    return api.patch(`/apex/admin/capstone/people/${registrationId}/`, { can_submit_capstone: canSubmit });
  },
  getAdminActivities() {
    return api.get("/apex/admin/activities/", { timeout: WAKE_TIMEOUT_MS });
  },
  createActivity(formData, onUploadProgress) {
    return api.post("/apex/admin/activities/", formData, { timeout: UPLOAD_TIMEOUT_MS, onUploadProgress });
  },
  updateActivity(id, payload) {
    return api.patch(`/apex/admin/activities/${id}/`, payload);
  },
  deleteActivity(id) {
    return api.delete(`/apex/admin/activities/${id}/`);
  },
};
