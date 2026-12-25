import {hasFeature,isFaculty,learnerFeatureForPath} from './utils/memberFeatures';
import {dashboardPath} from './utils/dashboardPath';
import InitialPasswordGate from './components/InitialPasswordGate';
import { canUseAdminTool } from './utils/institutionAccess';
import { activeAdminTool } from './utils/adminNavigation';
import { useLocation } from 'react-router-dom';
import './adminWorkspace.css';
import AdminWorkspaceBar from './components/AdminWorkspaceBar';
import React, { lazy, Suspense } from 'react';

import {
  BrowserRouter as Router,
  Routes,
  Route,
  Link,
  Navigate,
  Outlet
} from 'react-router-dom';

import {
  AuthProvider,
  useAuth
} from './context/AuthContext';

// =====================================================
// LAYOUT & NAVIGATION
// =====================================================

import Navbar from './components/Navbar';
import { ChatProvider } from './utils/chatNotifications';
import Sidebar from './components/Sidebar';
import Footer from './components/Footer';
import PublicInformation, { PageMetadata } from './pages/PublicInformation';
import { PortalTestBanner } from './components/PortalTestControls';
import PresenceTracker from './components/PresenceTracker';

// =====================================================
// PUBLIC PAGES
// =====================================================

const Home = lazy(() => import('./pages/Home'));
const About = lazy(() => import('./pages/About'));
const Login = lazy(() => import('./pages/Login'));
const Signup = lazy(() => import('./pages/Signup'));
const Unauthorized = lazy(() => import('./pages/Unauthorized'));
const Onboarding = lazy(() => import('./pages/Onboarding'));

// =====================================================
// STUDENT PAGES
// =====================================================

const StudentDashboard = lazy(() =>
  import('./pages/StudentDashboard')
);

const AnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage')
);

const RewardsPage = lazy(() =>
  import('./pages/RewardsPage')
);

const ResultDetail = lazy(() =>
  import('./pages/ResultDetail')
);

const MistakeNotebookPage = lazy(() =>
  import('./pages/MistakeNotebookPage')
);

const StreakPage = lazy(() =>
  import('./pages/StreakPage')
);

const PanicModePage = lazy(() =>
  import('./pages/PanicModePage')
);

// =====================================================
// TEACHER / EDUCATOR PAGES
// =====================================================

const TeacherDashboard = lazy(() =>
  import('./pages/TeacherDashboard')
);

const ExternalTeacherDashboard = lazy(() =>
  import('./pages/ExternalTeacherDashboard')
);

// NEW QUESTION PAPER BUILDER

const QuestionPaperBuilder = lazy(() =>
  import('./pages/QuestionPaperBuilder')
);

// =====================================================
// ADMIN PAGES
// =====================================================

const AdminDashboard = lazy(() =>
  import('./pages/AdminDashboard')
);
const SubAdminOverview = lazy(() => import('./pages/SubAdminOverview'));
const ActiveUsersPage = lazy(() => import('./pages/ActiveUsersPage'));
const TeamChatPage = lazy(() => import('./pages/TeamChatPage'));

function AdminHome(){
  const {user}=useAuth(),location=useLocation();
  return !user.isMainAdmin&&['','#stats'].includes(location.hash)?<SubAdminOverview/>:<AdminDashboard/>;
}

const AdminNavtaTest = lazy(() =>
  import('./pages/AdminNavtaTest')
);
const ChapterRevisionManager = lazy(() => import('./pages/ChapterRevisionManager'));
const PDFPreflight = lazy(() => import('./pages/PDFPreflight'));
const DuplicateQuestionCleanup = lazy(() => import('./pages/DuplicateQuestionCleanup'));
const InstitutionAdmin = lazy(() => import('./pages/InstitutionAdmin'));
const AccountAction = lazy(() => import('./pages/AccountAction'));
const InstitutionWorkspace = lazy(() => import('./pages/InstitutionWorkspace'));
const LearningTools = lazy(() => import('./components/LearningTools'));
const QualityDesk = lazy(() => import('./pages/QualityDesk'));
const QADashboard = lazy(() => import('./pages/QualityDesk').then(m=>({default:m.QADashboard})));
const GuardianPortal = lazy(() => import('./pages/GuardianPortal'));
const GuardianAdmin = lazy(() => import('./pages/GuardianPortal').then(m=>({default:m.GuardianAdmin})));
const Tocho = lazy(() => import('./pages/Tocho'));

const PDFQuestionCropper = lazy(() =>
  import('./pages/PDFQuestionCropper')
);

// =====================================================
// SHARED PAGES
// =====================================================

const NavtaTestPage = lazy(() =>
  import('./pages/NavtaTestPage')
);

const NotesPage = lazy(() =>
  import('./pages/LearningNotes')
);

const ChapterRevisionLibrary = lazy(() =>
  import('./pages/ChapterRevisionLibrary')
);

const PYQPage = lazy(() =>
  import('./pages/PYQPage')
);

const AssessmentPage = lazy(() =>
  import('./pages/AssessmentPage')
);

const ProfilePage = lazy(() =>
  import('./pages/ProfilePage')
);

const SettingsPage = lazy(() =>
  import('./pages/SettingsPage')
);

// =====================================================
// PUBLIC LAYOUT
// =====================================================

function DefaultEntry({children}) {
  const {user,loading}=useAuth();
  if(loading)return <RouteLoader />;
  return user?<Navigate to={dashboardPath(user)} replace />:children;
}

function PublicLayout() {
  return (
    <div
      className="
        min-h-screen
        flex
        flex-col
        bg-transparent
      "
    >
      <Navbar />

      <main
        className="
          flex-1
          bg-transparent
        "
      >
        <PortalTestBanner />
        <Outlet />
      </main>

      <Footer />
    </div>
  );
}

// =====================================================
// DASHBOARD LAYOUT
// =====================================================

function DashboardLayout() {
  const location=useLocation();
  const {
    user,
    loading
  } = useAuth();

  // ===================================================
  // LOADING
  // ===================================================

  if (loading) {
    return (
      <div
        className="
          h-screen
          w-screen
          flex
          items-center
          justify-center
          bg-transparent
        "
      >
        <div
          className="
            h-8
            w-8
            animate-spin
            rounded-full
            border-4
            border-primary-500
            border-t-transparent
          "
        />
      </div>
    );
  }

  // ===================================================
  // NOT LOGGED IN
  // ===================================================

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
      />
    );
  }

  // ===================================================
  // PROFILE COMPLETION
  // ===================================================

  if (user.mustChangePassword) return <InitialPasswordGate />;

  if (
    !user.isProfileComplete &&
    user.role !== 'admin' &&
    window.location.pathname !== '/onboarding'
  ) {
    return (
      <Navigate
        to="/onboarding"
        replace
      />
    );
  }

  // ===================================================
  // DASHBOARD LAYOUT
  // ===================================================

  return (
    <ChatProvider key={[user.id || user._id, user.role, user.institution?._id || user.institution].join(':')}>
    <div className={"min-h-screen flex flex-col bg-transparent " + (user.role === 'admin' ? 'navta-admin-shell' : '')}>
      <Navbar />
      <div className="flex-1 flex flex-col md:flex-row w-full max-w-[1600px] mx-auto bg-transparent">
        <Sidebar />

        <main
          className="
            flex-1
            p-3
            sm:p-4
            lg:p-5
            xl:p-6
            overflow-x-hidden
            bg-transparent
            navta-main-content
          "
        >
          {user.role === 'admin' && <AdminWorkspaceBar />}
          <PortalTestBanner />
          {user.role==='admin' && location.pathname.startsWith('/admin') && !canUseAdminTool(user,activeAdminTool(location.pathname,location.hash)) ? <p role="alert">The Main Admin has not granted access to this tool. <Link to="/admin">Return to Overview</Link>.</p> : <MemberFeatureGate><Outlet /></MemberFeatureGate>}
        </main>
      </div>

      <Footer />
    </div>
    </ChatProvider>
  );
}

// =====================================================
// ROLE GUARD
// =====================================================

function MemberFeatureGate({children}){const {user}=useAuth(),location=useLocation();const needed=learnerFeatureForPath(location.pathname);if(user?.institution&&needed&&!needed.some(id=>hasFeature(user,id)))return <div className="institution-ui inst-card"><h1>Feature access</h1><p>Your administrator has not enabled this feature. Open My Institution or choose another available tool.</p></div>;return children;}
function FacultyHome({children}){const {user}=useAuth();return isFaculty(user)?<InstitutionWorkspace/>:children;}

function RoleGuard({
  allowedRoles
}) {
  const {
    user,
    loading
  } = useAuth();

  if (loading) {
    return null;
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
      />
    );
  }

  if (
    !allowedRoles.includes(
      user.role
    ) && !(allowedRoles.length===1 && allowedRoles[0]==='student' && isFaculty(user))
  ) {
    return (
      <Navigate
        to="/unauthorized"
        replace
      />
    );
  }

  return <Outlet />;
}

// =====================================================
// ROUTE LOADING FALLBACK
// =====================================================

function RouteLoader() {
  return (
    <div
      className="
        min-h-[50vh]
        w-full
        flex
        items-center
        justify-center
        bg-transparent
      "
      aria-live="polite"
      aria-label="Loading page"
    >
      <div
        className="
          h-8
          w-8
          animate-spin
          rounded-full
          border-4
          border-primary-500
          border-t-transparent
        "
      />
    </div>
  );
}

// =====================================================
// MAIN APP
// =====================================================

export default function App() {
  return (
    <AuthProvider>
      <Router>

        <PageMetadata />
        <PresenceTracker />

        <Suspense fallback={<RouteLoader />}>
          <Routes>

            {/* =================================================
                PUBLIC ROUTES
            ================================================= */}

            <Route
              element={
                <PublicLayout />
              }
            >
              <Route
                path="/"
                element={
                  <DefaultEntry><Home /></DefaultEntry>
                }
              />

              <Route
                path="/about"
                element={
                  <About />
                }
              />

              <Route
                path="/login"
                element={
                  <DefaultEntry><Login /></DefaultEntry>
                }
              />

              <Route path="/contact" element={<PublicInformation />} />
              <Route path="/terms" element={<PublicInformation />} />
              <Route path="/privacy" element={<PublicInformation />} />
              <Route path="/forgot-password" element={<AccountAction />} />
              <Route path="/account-action" element={<AccountAction />} />
              <Route
                path="/signup"
                element={
                  <DefaultEntry><Signup /></DefaultEntry>
                }
              />

              <Route
                path="/unauthorized"
                element={
                  <Unauthorized />
                }
              />

              <Route
                path="/onboarding"
                element={
                  <Onboarding />
                }
              />
            </Route>

            {/* =================================================
                SECURE DASHBOARD LAYOUT
            ================================================= */}

            <Route
              element={
                <DashboardLayout />
              }
            >

              <Route element={<RoleGuard allowedRoles={['parent']} />}><Route path="/guardian" element={<GuardianPortal />} /><Route path="/guardian/settings" element={<SettingsPage />} /></Route>
              {/* =================================================
                  STUDENT ONLY
              ================================================= */}

              <Route
                element={
                  <RoleGuard
                    allowedRoles={[
                      'student'
                    ]}
                  />
                }
              >
                <Route
                  path="/dashboard"
                  element={
                    <StudentDashboard />
                  }
                />

                <Route
                  path="/mistake-notebook"
                  element={
                    <MistakeNotebookPage />
                  }
                />

                <Route
                  path="/streak"
                  element={
                    <StreakPage />
                  }
                />

                <Route
                  path="/panic-mode"
                  element={
                    <PanicModePage />
                  }
                />

                <Route
                  path="/analytics"
                  element={
                    <AnalyticsPage />
                  }
                />

                <Route
                  path="/rewards"
                  element={
                    <RewardsPage />
                  }
                />

                <Route
                  path="/results/:resultId"
                  element={
                    <ResultDetail />
                  }
                />
              </Route>

              {/* =================================================
                  TEACHER ONLY
              ================================================= */}

              <Route
                element={
                  <RoleGuard
                    allowedRoles={[
                      'teacher'
                    ]}
                  />
                }
              >
                <Route
                  path="/teacher"
                  element={
                    <FacultyHome><TeacherDashboard /></FacultyHome>
                  }
                />
              </Route>

              {/* =================================================
                  EXTERNAL TEACHER ONLY
              ================================================= */}

              <Route
                element={
                  <RoleGuard
                    allowedRoles={[
                      'external_teacher'
                    ]}
                  />
                }
              >
                <Route
                  path="/external-teacher"
                  element={
                    <FacultyHome><ExternalTeacherDashboard /></FacultyHome>
                  }
                />
              </Route>

              {/* =================================================
                  QUESTION PAPER BUILDER
                  TEACHER + EXTERNAL TEACHER + ADMIN
              ================================================= */}

              <Route
                element={
                  <RoleGuard
                    allowedRoles={[
                      'teacher',
                      'external_teacher',
                      'admin'
                    ]}
                  />
                }
              >
                <Route
                  path="/teacher/question-paper-builder"
                  element={
                    <QuestionPaperBuilder />
                  }
                />

                <Route
                  path="/educator/question-paper-builder"
                  element={
                    <QuestionPaperBuilder />
                  }
                />
              </Route>

              {/* =================================================
                  ADMIN ONLY
              ================================================= */}

              <Route
                element={
                  <RoleGuard
                    allowedRoles={[
                      'admin'
                    ]}
                  />
                }
              >
                <Route
                  path="/admin"
                  element={
                    <AdminHome />
                  }
                />

                <Route
                  path="/admin/navta-test"
                  element={
                    <AdminNavtaTest />
                  }
                />
                <Route path="/admin/institutions" element={<InstitutionAdmin />} />
                <Route path="/admin/learning-tools" element={<LearningTools />} />
                <Route path="/admin/import-quality" element={<QualityDesk />} />
                <Route path="/admin/guardians" element={<GuardianAdmin />} />
                <Route path="/admin/qa" element={<QADashboard />} />
                <Route path="/admin/team" element={<InstitutionAdmin teamOnly />} />
                <Route path="/admin/active-users" element={<ActiveUsersPage />} />
                <Route path="/admin/team-chat" element={<TeamChatPage />} />
                <Route path="/admin/chapter-revision" element={<ChapterRevisionManager />} />
                <Route path="/admin/pdf-check" element={<PDFPreflight />} />
                <Route path="/admin/question-duplicates" element={<DuplicateQuestionCleanup />} />
                <Route path="/admin/tocho" element={<Tocho />} />

                <Route
                  path="/admin/pdf-question-cropper"
                  element={
                    <PDFQuestionCropper />
                  }
                />

                {/* Admin can also open Question Paper Builder */}

                <Route
                  path="/admin/question-paper-builder"
                  element={
                    <QuestionPaperBuilder />
                  }
                />
              </Route>

              {/* =================================================
                  SHARED SECURE PAGES
              ================================================= */}

              <Route
                element={
                  <RoleGuard
                    allowedRoles={[
                      'student',
                      'teacher',
                      'admin',
                      'external_teacher'
                    ]}
                  />
                }
              >
                <Route path="/institution" element={<InstitutionWorkspace />} />
                <Route path="/revision" element={<ChapterRevisionLibrary />} />
                <Route
                  path="/notes"
                  element={
                    <NotesPage />
                  }
                />

                <Route
                  path="/pyqs"
                  element={
                    <PYQPage />
                  }
                />

                <Route
                  path="/navta-test"
                  element={
                    <NavtaTestPage />
                  }
                />

                <Route
                  path="/assessments"
                  element={
                    <AssessmentPage />
                  }
                />

                <Route
                  path="/profile"
                  element={
                    <ProfilePage />
                  }
                />

                <Route
                  path="/settings"
                  element={
                    <SettingsPage />
                  }
                />
              </Route>

            </Route>

            {/* =================================================
                CATCH ALL
            ================================================= */}

            <Route
              path="*"
              element={
                <Navigate
                  to="/"
                  replace
                />
              }
            />

          </Routes>
        </Suspense>

      </Router>
    </AuthProvider>
  );
}
