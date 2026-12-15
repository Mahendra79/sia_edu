import { Navigate } from "react-router-dom";

import LoadingSpinner from "./LoadingSpinner";
import { useAuth } from "../context/AuthContext";

export default function ProtectedRoute({ children, adminOnly = false, allowMonitor = false }) {
  const { loading, isAuthenticated, isAdmin, isApexMonitor } = useAuth();

  // The Apex admin page opens for a known admin or monitor while the session is checked behind it;
  // the server still decides what each request may see.
  const opensEarly = allowMonitor && (isAdmin || isApexMonitor);
  if (loading && !opensEarly) {
    return <LoadingSpinner label="Checking session..." />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (adminOnly && !isAdmin && !(allowMonitor && isApexMonitor)) {
    return <Navigate to="/user/dashboard" replace />;
  }

  if (!adminOnly && isAdmin && window.location.pathname.startsWith("/user")) {
    return <Navigate to="/admin/dashboard" replace />;
  }

  return children;
}
