import { Suspense, lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import LoadingSpinner from "./components/LoadingSpinner";
import ProtectedRoute from "./components/ProtectedRoute";
import Chatbot from "./components/Chatbot";
import { useSiteSettings } from "./context/SiteSettingsContext";

const Home = lazy(() => import("./pages/Home"));
const Learn = lazy(() => import("./pages/Learn"));
const ApexLanding = lazy(() => import("./apex/ApexLanding"));
const ApexPortal = lazy(() => import("./apex/ApexPortal"));
const ApexQuiz = lazy(() => import("./apex/ApexQuiz"));
const ApexResearchIdea = lazy(() => import("./apex/ApexResearchIdea"));
const ApexChallenge = lazy(() => import("./apex/ApexChallenge"));
const HdqsLab = lazy(() => import("./pages/HdqsLab"));
const Login = lazy(() => import("./pages/Login"));
const Signup = lazy(() => import("./pages/Signup"));
const VerifyEmail = lazy(() => import("./pages/VerifyEmail"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const Billing = lazy(() => import("./pages/Billing"));
const CourseDetails = lazy(() => import("./pages/CourseDetails"));
const FreeCourseWatch = lazy(() => import("./pages/FreeCourseWatch"));
const Success = lazy(() => import("./pages/Success"));
const Failure = lazy(() => import("./pages/Failure"));
const Privacy = lazy(() => import("./pages/Privacy"));
const Terms = lazy(() => import("./pages/Terms"));
const NotFound = lazy(() => import("./pages/NotFound"));

const AdminDashboard = lazy(() => import("./admin/AdminDashboard"));
const AdminProfile = lazy(() => import("./admin/Profile"));
const ManageCourses = lazy(() => import("./admin/ManageCourses"));
const ManageUsers = lazy(() => import("./admin/ManageUsers"));
const AdminPayments = lazy(() => import("./admin/Payments"));
const DatabaseEditor = lazy(() => import("./admin/DatabaseEditor"));
const MISReports = lazy(() => import("./admin/MISReports"));
const ChatbotQA = lazy(() => import("./admin/ChatbotQA"));
const AdminLMS = lazy(() => import("./admin/AdminLMS"));
const ManageFreeCourses = lazy(() => import("./admin/ManageFreeCourses"));
const AdminQuiz = lazy(() => import("./admin/AdminQuiz"));
const AdminApex = lazy(() => import("./admin/AdminApex"));

const UserDashboard = lazy(() => import("./user/UserDashboard"));
const Profile = lazy(() => import("./user/Profile"));
const MyCourses = lazy(() => import("./user/MyCourses"));
const PaymentHistory = lazy(() => import("./user/PaymentHistory"));
const LMSPortal = lazy(() => import("./user/LMSPortal"));
const LessonPlayer = lazy(() => import("./user/LessonPlayer"));
const QuizPlayer = lazy(() => import("./user/QuizPlayer"));

export default function App() {
  const { chatbotEnabled } = useSiteSettings();

  return (
    <Suspense fallback={<LoadingSpinner label="Loading page..." />}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/learn" element={<Learn />} />
        <Route path="/apex-quantum" element={<ApexLanding />} />
        <Route path="/apex-quantum/portal" element={<ApexPortal />} />
        <Route path="/apex-quantum/quiz/:quizId" element={<ApexQuiz />} />
        <Route path="/apex-quantum/research-idea" element={<ApexResearchIdea />} />
        <Route
          path="/apex-quantum/quiz/:quizId/try"
          element={
            <ProtectedRoute adminOnly>
              <ApexQuiz trial />
            </ProtectedRoute>
          }
        />
        <Route path="/apex-quantum/challenge/:challengeId" element={<ApexChallenge />} />
        <Route path="/hdqs-visual-lab" element={<HdqsLab />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/course/:id" element={<CourseDetails />} />
        <Route path="/free-course/:id" element={<FreeCourseWatch />} />
        <Route
          path="/billing/:courseId"
          element={
            <ProtectedRoute>
              <Billing />
            </ProtectedRoute>
          }
        />
        <Route
          path="/success"
          element={
            <ProtectedRoute>
              <Success />
            </ProtectedRoute>
          }
        />
        <Route
          path="/failure"
          element={
            <ProtectedRoute>
              <Failure />
            </ProtectedRoute>
          }
        />

        <Route
          path="/admin/dashboard"
          element={
            <ProtectedRoute adminOnly>
              <AdminDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/profile"
          element={
            <ProtectedRoute adminOnly>
              <AdminProfile />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/courses"
          element={
            <ProtectedRoute adminOnly>
              <ManageCourses />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <ProtectedRoute adminOnly>
              <ManageUsers />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/payments"
          element={
            <ProtectedRoute adminOnly>
              <AdminPayments />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/database"
          element={
            <ProtectedRoute adminOnly>
              <DatabaseEditor />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/reports"
          element={
            <ProtectedRoute adminOnly>
              <MISReports />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/chatbot"
          element={
            <ProtectedRoute adminOnly>
              <ChatbotQA />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/lms"
          element={
            <ProtectedRoute adminOnly>
              <AdminLMS />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/quiz"
          element={
            <ProtectedRoute adminOnly>
              <AdminQuiz />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/apex"
          element={
            <ProtectedRoute adminOnly allowMonitor>
              <AdminApex />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/free-courses"
          element={
            <ProtectedRoute adminOnly>
              <ManageFreeCourses />
            </ProtectedRoute>
          }
        />

        <Route
          path="/user/dashboard"
          element={
            <ProtectedRoute>
              <UserDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/user/profile"
          element={
            <ProtectedRoute>
              <Profile />
            </ProtectedRoute>
          }
        />
        <Route
          path="/user/my-courses"
          element={
            <ProtectedRoute>
              <MyCourses />
            </ProtectedRoute>
          }
        />
        <Route
          path="/user/payment-history"
          element={
            <ProtectedRoute>
              <PaymentHistory />
            </ProtectedRoute>
          }
        />
        <Route
          path="/user/lms/:courseId"
          element={
            <ProtectedRoute>
              <LMSPortal />
            </ProtectedRoute>
          }
        />
        <Route
          path="/user/lms/:courseId/module/:moduleId/lesson/:lessonId"
          element={
            <ProtectedRoute>
              <LessonPlayer />
            </ProtectedRoute>
          }
        />
        <Route
          path="/user/lms/:courseId/quiz/:quizId"
          element={
            <ProtectedRoute>
              <QuizPlayer />
            </ProtectedRoute>
          }
        />

        <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
        <Route path="/user" element={<Navigate to="/user/dashboard" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      {chatbotEnabled && <Chatbot />}
    </Suspense>
  );
}
