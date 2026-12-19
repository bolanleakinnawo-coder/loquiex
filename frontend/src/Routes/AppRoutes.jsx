import { lazy, Suspense, useEffect, useState } from "react";
import { Routes, Route, Navigate } from "react-router-dom";

// The previous landing page (Pages/LandingPage.jsx) is kept but not routed
// (Sheriff, 2026-11-26). "/landingpage" shows the new one.
import NewLandingPage from "../Pages/NewLandingPage";
import AppLayout from "../Components/layout/AppLayout";
import Home from "../Pages/Home";
import Practice from "../Pages/Practice";
import Challenges from "../Pages/Challenges";
import Learn from "../Pages/Learn";
import LearnResource from "../Pages/LearnResource";
import AdminLearnResources from "../Pages/AdminLearnResources";
import Club from "../Pages/Club";
import AdminClub from "../Pages/AdminClub";
import Library from "../Pages/Library";
import Profile from "../Pages/Profile";
import AdminTestimonials from "../Pages/AdminTestimonials";
import AdminOverview from "../Pages/AdminOverview";
import AdminSubscribers from "../Pages/AdminSubscribers";
import AdminPayments from "../Pages/AdminPayments";
import AdminProductNotifications from "../Pages/AdminProductNotifications";
import AdminLayout from "../Components/layout/AdminLayout";
import AdminNotifications from "../Pages/AdminNotifications";
import AdminEmails from "../Pages/AdminEmails";
import AdminFreeInfinity from "../Pages/AdminFreeInfinity";
import {
  AdminGroupAnalytics,
  AdminLearnAnalytics,
  AdminPracticeAnalytics,
  AdminSubscriptions,
} from "../Pages/AdminDashboard";
import Registration from "../Pages/Registration";
import Login from "../Pages/Login";
import ForgotPassword from "../Pages/ForgotPassword";
import ResetPassword from "../Pages/ResetPassword";
import VerifyEmail from "../Pages/VerifyEmail";
import RestoreAccount from "../Pages/RestoreAccount";
import PrivacyPolicy from "../Pages/PrivacyPolicy";
import TermsAndConditions from "../Pages/TermsAndConditions";
import ProtectedRoute from "./ProtectedRoute";
import NotFound from "../Pages/NotFound";

import PracticeSession from "../Pages/PracticeSession";
import WelcomeIntro from "../Pages/WelcomeIntro"; // NEW
import ReadyIntro from "../Pages/ReadyIntro"; // NEW
import Waitlist from "../Pages/Waitlist";
import Membership from "../Pages/Membership";
import CreditStore from "../Pages/CreditStore";
import CreditPurchases from "../Pages/CreditPurchases";
import { loadCredits } from "../lib/credits";
import { runAtRelease } from "../lib/correctionsRelease";

// Credits (Dec 2026): the Credit Store replaces Membership once credits are
// on for the member (testers until 19 Dec, then everyone). The Membership
// page is kept for everyone else.
function MembershipOrCredits() {
  const [creditsLive, setCreditsLive] = useState(null);
  useEffect(() => {
    let active = true;
    let cancelRelease = () => {};
    const refresh = async () => {
      try {
        const data = await loadCredits();
        if (!active) return;
        const live = Boolean(data.credits?.live);
        setCreditsLive(live);
        if (!live && data.releaseAt) {
          cancelRelease = runAtRelease(data.releaseAt, refresh);
        }
      } catch (error) {
        console.error("Credit access check failed:", error.message);
        if (active) setCreditsLive(false);
      }
    };
    refresh();
    return () => {
      active = false;
      cancelRelease();
    };
  }, []);
  if (creditsLive === null) return null;
  return creditsLive ? <CreditStore /> : <Membership />;
}
import TeamJoin from "../Pages/TeamJoin";
import MyTeam from "../Pages/MyTeam";
import { useParams } from "react-router-dom";

// Old invite links (/app/team/join/CODE) go to the public invite page.
function OldTeamInvite() {
  const { code } = useParams();
  return <Navigate to={`/team/join/${code}`} replace />;
}
import HelpSupport from "../Pages/HelpSupport";
import {
  GroupPracticeIntro,
  GroupPracticeRoom,
  GroupPracticeStart,
  GroupPracticeCall,
  GroupPracticeJoin,
} from "../Pages/GroupPractice";

// The book reader brings in the PDF library, so it only loads when opened.
const BookReader = lazy(() => import("../Pages/BookReader"));

// Round 31 (Sheriff): the installed phone app never shows the landing page.
// Opened from the Home Screen, it goes straight into Loquiex (log in first if
// needed). In a normal browser tab the landing page shows as usual.
function isInstalledApp() {
  if (typeof window === "undefined") return false;
  return (
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches) ||
    window.navigator.standalone === true
  );
}

function LandingOrApp() {
  return isInstalledApp() ? <Navigate to="/app/home" replace /> : <NewLandingPage />;
}

export default function AppRoutes() {
  return (
    <Routes>
      {/* Round 31 (Sheriff, 2026-11-28): loquiex.app now opens the landing
          page as the main page. /landingpage still works too. The coming soon
          page (Pages/ComingSoon.jsx) is kept but no longer shown. */}
      <Route path="/" element={<LandingOrApp />} />
      <Route path="/landingpage" element={<LandingOrApp />} />
      <Route path="/welcome" element={<WelcomeIntro />} /> {/* NEW */}
      <Route path="/register" element={<Registration />} />
      <Route path="/ready" element={<ReadyIntro />} /> {/* NEW */}
      <Route path="/waitlist" element={<Waitlist />} />
      <Route path="/login" element={<Login />} />
      <Route path="/team/join/:code" element={<TeamJoin />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      {/* Round 17: the link in the "Verify your email" email. */}
      <Route path="/verify-email" element={<VerifyEmail />} />
      {/* Round 37: the Restore my account button in the account deleted email. */}
      <Route path="/restore-account" element={<RestoreAccount />} />
      <Route path="/privacy-policy" element={<PrivacyPolicy />} />
      <Route path="/terms-and-conditions" element={<TermsAndConditions />} />
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<AdminOverview />} />
        <Route path="testimonials" element={<AdminTestimonials />} />
        <Route path="subscribers" element={<AdminSubscribers />} />
        <Route path="payments" element={<AdminPayments />} />
        {/* Round 14 (Sheriff): dashboard sections. */}
        <Route path="practice" element={<AdminPracticeAnalytics />} />
        <Route path="learn-analytics" element={<AdminLearnAnalytics />} />
        <Route path="group-practice" element={<AdminGroupAnalytics />} />
        <Route path="subscriptions" element={<AdminSubscriptions />} />
        <Route path="notifications" element={<AdminNotifications />} />
        <Route path="emails" element={<AdminEmails />} />
        <Route path="free-infinity" element={<AdminFreeInfinity />} />
        {/* Round 43 (Sheriff): Club testers, launch switch, challenges, updates, posts. */}
        <Route path="club" element={<AdminClub />} />
        {/* Dec 2026 (Sheriff): the founder creates and edits Learn resources. */}
        <Route path="learn" element={<AdminLearnResources />} />
        <Route
          path="product-notifications"
          element={<AdminProductNotifications />}
        />
        <Route
          path="waitlist"
          element={<Navigate to="/admin/product-notifications" replace />}
        />
      </Route>
      <Route element={<ProtectedRoute />}>
        <Route path="/app" element={<AppLayout />}>
          <Route index element={<Navigate to="/app/home" replace />} />
          <Route path="home" element={<Home />} />
          <Route path="practice" element={<Practice />} />
          <Route path="challenges" element={<Challenges />} />
          <Route path="library" element={<Library />} />
          <Route path="profile" element={<Profile />} />
          <Route path="club" element={<Club />} />
          <Route path="learn" element={<Learn />} />
          <Route path="learn/r/:slug" element={<LearnResource />} />
          <Route
            path="learn/read/:bookId"
            element={
              <Suspense fallback={null}>
                <BookReader />
              </Suspense>
            }
          />

          <Route path="practice/prepare" element={<PracticeSession />} />
          <Route path="practice/yap-session" element={<PracticeSession />} />
          <Route
            path="practice/research-session"
            element={<PracticeSession />}
          />
          <Route path="membership" element={<MembershipOrCredits />} />
          <Route path="credits" element={<CreditStore />} />
          <Route path="credits/purchases" element={<CreditPurchases />} />
          <Route path="team" element={<MyTeam />} />
          <Route path="team/join/:code" element={<OldTeamInvite />} />
          <Route path="help" element={<HelpSupport />} />
          <Route path="group-practice" element={<GroupPracticeIntro />} />
          <Route path="group-practice/room" element={<GroupPracticeRoom />} />
          <Route path="group-practice/start" element={<GroupPracticeStart />} />
          <Route
            path="group-practice/room/:roomId"
            element={<GroupPracticeCall />}
          />
          <Route path="group-practice/join" element={<GroupPracticeJoin />} />
          <Route
            path="group-practice/join/:code"
            element={<GroupPracticeJoin />}
          />
        </Route>
      </Route>
      {/* Round 22 (Sheriff): a wrong address shows "Page not found". */}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
