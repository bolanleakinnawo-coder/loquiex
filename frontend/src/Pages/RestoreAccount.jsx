import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, LinkIcon, UserCheck } from "lucide-react";
import axios from "axios";

const API_URL = import.meta.env.VITE_API_URL;
const TOKEN_KEY = "loquiex.restoreToken";

// Round 37 (Sheriff): the Restore my account button in the account deleted
// email lands here (?token=...). A deleted account can be restored for 30
// days. The token is moved out of the address bar straight away, like the
// verify and reset pages do.
function readToken() {
  const fromUrl = new URLSearchParams(window.location.search).get("token");
  try {
    if (fromUrl) {
      sessionStorage.setItem(TOKEN_KEY, fromUrl);
      window.history.replaceState(null, "", window.location.pathname);
      return fromUrl;
    }
    return sessionStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return fromUrl || "";
  }
}

function forgetToken() {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage blocked: nothing kept.
  }
}

function RestoreAccount() {
  const [token] = useState(readToken);
  const [status, setStatus] = useState(token ? "checking" : "invalid");

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    axios
      .post(`${API_URL}/user/restore-account`, { token })
      .then(() => {
        if (!active) return;
        forgetToken();
        setStatus("done");
      })
      .catch((err) => {
        if (!active) return;
        if (err.response?.data?.code === "RESTORE_LINK_INVALID") {
          forgetToken();
          setStatus("invalid");
        } else {
          setStatus("error");
        }
      });
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <main className="registration-page login-page">
      <div className="registration-container">
        {status === "checking" && (
          <div className="registration-header">
            <h1>Restoring your account…</h1>
            <p>This only takes a moment.</p>
          </div>
        )}

        {status === "done" && (
          <>
            <div className="registration-header">
              <span className="auth-icon" aria-hidden="true">
                <UserCheck size={26} />
              </span>
              <h1>Your account is back</h1>
              <p>Log in to pick up where you left off.</p>
            </div>
            <Link to="/login" className="registration-next auth-full auth-link-button">
              Log in
            </Link>
          </>
        )}

        {status === "invalid" && (
          <>
            <div className="registration-header">
              <span className="auth-icon" aria-hidden="true">
                <LinkIcon size={24} />
              </span>
              <h1>This link has expired</h1>
              <p>
                Restore links work for 30 days after an account is deleted, and only once.
              </p>
            </div>
            <Link to="/register" className="registration-next auth-full auth-link-button">
              Sign up
            </Link>
          </>
        )}

        {status === "error" && (
          <>
            <div className="registration-header">
              <h1>Something went wrong</h1>
              <p>We couldn&apos;t restore your account just now. Please open the link again in a moment.</p>
            </div>
            <button
              type="button"
              className="registration-next auth-full"
              onClick={() => window.location.reload()}
            >
              Try again
            </button>
          </>
        )}

        <p className="login-switch">
          <Link to="/login" className="auth-back-link">
            <ArrowLeft size={15} /> Back to log in
          </Link>
        </p>
      </div>
    </main>
  );
}

export default RestoreAccount;
