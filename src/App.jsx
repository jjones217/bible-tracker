import { useState, useEffect, useCallback, useRef } from "react";
import { ChevronDown, ChevronRight, BookOpen, RotateCcw, Award, LogOut } from "lucide-react";
import { initializeApp } from "firebase/app";
import { getDatabase, ref, update, push } from "firebase/database";
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut } from "firebase/auth";
import { BIBLE_BOOKS } from "./bibleBooks";
import { C } from "./theme";
import {
  pausePlan, resumePlan, reopenPlan, finishPlan, setMissedDays, setFinishDate, getPlanState,
} from "./planEngine";
import { markChapter, checkPlanChapter, changePlan, usablePlans, resetReading } from "./planSync";
import { listenToUser } from "./liveData";
import { localToday, useToday } from "./useToday";
import { Modal, NewFinishDate } from "./planUi";
import TodayCard from "./TodayCard";
import PlanScreen from "./PlanScreen";

const firebaseConfig = {
  apiKey: "AIzaSyDcGf3RewwFxVzQmQWl3-LhasbJNNob5eU",
  authDomain: "bible-tracker-f7fa8.firebaseapp.com",
  databaseURL: "https://bible-tracker-f7fa8-default-rtdb.firebaseio.com",
  projectId: "bible-tracker-f7fa8",
  storageBucket: "bible-tracker-f7fa8.firebasestorage.app",
  messagingSenderId: "587610044890",
  appId: "1:587610044890:web:0df524416f2636c4ff28e3",
  measurementId: "G-R57HCKQ2HC"
};

const app = initializeApp(firebaseConfig);
const database = getDatabase(app);
const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

const TOTAL_CHAPTERS = BIBLE_BOOKS.reduce((sum, b) => sum + b.chapters, 0);

function initData() {
  const data = {};
  BIBLE_BOOKS.forEach((book) => {
    data[book.name] = {};
    for (let i = 1; i <= book.chapters; i++) {
      data[book.name][i] = 0;
    }
  });
  return data;
}

// How each stored value becomes app state. Empty means the read worked and nothing is there.
const SOURCES = {
  reading: (value) => value || initData(),
  chapterTimestamps: (value) => value || {},
  plans: usablePlans,
};

// A save still unconfirmed after this long is worth telling the user about.
const UNSAVED_NOTICE_MS = 2000;

const emptySession = (uid) => ({ uid, data: null, plans: {}, stop: null, timers: new Set(), late: new Set() });

function endSession(session) {
  session.stop?.();
  session.timers.forEach(clearTimeout);
}

function getBookStats(data, bookName, totalChapters) {
  let read = 0, totalReads = 0;
  for (let i = 1; i <= totalChapters; i++) {
    const count = data[bookName]?.[i] || 0;
    if (count > 0) read++;
    totalReads += count;
  }
  return { read, totalReads, pct: totalChapters > 0 ? (read / totalChapters) * 100 : 0 };
}

function getOverallStats(data) {
  let totalRead = 0, totalReads = 0;
  BIBLE_BOOKS.forEach((book) => {
    const s = getBookStats(data, book.name, book.chapters);
    totalRead += s.read;
    totalReads += s.totalReads;
  });
  return { totalRead, totalReads, pct: (totalRead / TOTAL_CHAPTERS) * 100 };
}

function formatTimestamp(isoString) {
  if (!isoString) return "";
  const date = new Date(isoString);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return diffMins + "m ago";
  if (diffHours < 24) return diffHours + "h ago";
  if (diffDays < 7) return diffDays + "d ago";
  
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

const statusButtonStyle = {
  background: "transparent", border: "1px solid " + C.borderAccent, color: C.textMid,
  borderRadius: 8, padding: "7px 20px", cursor: "pointer", fontSize: 13,
  fontFamily: "'Palatino Linotype', 'Book Antiqua', Palatino, serif",
};

function StatusScreen({ message, children }) {
  return (
    <div style={{
      minHeight: "100vh", background: C.bg, display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center", gap: 20, padding: "0 16px", textAlign: "center",
      fontFamily: "'Palatino Linotype', 'Book Antiqua', Palatino, serif",
    }}>
      <div style={{ color: C.accent, fontSize: 18, letterSpacing: 2 }}>{message}</div>
      {children}
    </div>
  );
}

function SignInScreen() {
  const [signingIn, setSigningIn] = useState(false);
  
  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      console.error("Sign-in error:", error);
      setSigningIn(false);
    }
  };

  return (
    <div style={{
      minHeight: "100vh",
      background: C.bg,
      color: C.text,
      fontFamily: "'Palatino Linotype', 'Book Antiqua', Palatino, serif",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      position: "relative",
      overflow: "hidden",
    }}>
      <div style={{
        position: "fixed", inset: 0, pointerEvents: "none", zIndex: 0,
        background: "radial-gradient(ellipse at 20% 50%, rgba(111,207,138,0.04) 0%, transparent 60%), radial-gradient(ellipse at 80% 20%, rgba(45,122,74,0.06) 0%, transparent 50%), radial-gradient(ellipse at 50% 80%, rgba(111,207,138,0.03) 0%, transparent 50%)"
      }} />
      
      <div style={{
        position: "relative",
        zIndex: 1,
        textAlign: "center",
        background: "linear-gradient(135deg, " + C.cardBg + " 0%, " + C.cardBgAlt + " 100%)",
        padding: "48px 40px",
        borderRadius: 16,
        border: "1px solid " + C.borderAccent,
        maxWidth: 400,
        margin: "0 16px",
      }}>
        <BookOpen size={48} color={C.accent} style={{ marginBottom: 16 }} />
        <h1 style={{ 
          margin: "0 0 8px", 
          fontSize: 28, 
          fontWeight: 400, 
          letterSpacing: 3, 
          color: C.accent, 
          textTransform: "uppercase" 
        }}>
          Scripture Tracker
        </h1>
        <p style={{ margin: "0 0 32px", fontSize: 14, color: C.textMid, letterSpacing: 0.5 }}>
          Track your journey through God&apos;s Word
        </p>
        
        <button
          onClick={handleSignIn}
          disabled={signingIn}
          style={{
            width: "100%",
            background: signingIn ? "rgba(111,207,138,0.1)" : "linear-gradient(135deg, " + C.accentDark + ", " + C.accent + ")",
            border: "1px solid " + C.accent,
            color: signingIn ? C.textDim : C.bg,
            padding: "14px 24px",
            borderRadius: 8,
            fontSize: 15,
            fontWeight: 500,
            cursor: signingIn ? "not-allowed" : "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            transition: "all 0.2s",
            fontFamily: "'Palatino Linotype', 'Book Antiqua', Palatino, serif",
          }}
        >
          {signingIn ? "Signing in..." : "Sign in with Google"}
        </button>
        
        <p style={{ margin: "24px 0 0", fontSize: 12, color: C.textDim }}>
          Your reading progress will sync across all your devices
        </p>
      </div>
    </div>
  );
}

export default function BibleTracker() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [data, setData] = useState(null);
  const [chapterTimestamps, setChapterTimestamps] = useState({});
  const [expandedBook, setExpandedBook] = useState(null);
  const [filter, setFilter] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [showReset, setShowReset] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);
  const [plans, setPlans] = useState({});
  const [planScreen, setPlanScreen] = useState(null);
  const [resumeId, setResumeId] = useState(null);
  const today = useToday();

  // Who is loaded, and their latest counts and plans. Replaced on every load, so
  // anything still in flight for an earlier session can tell that it is stale.
  const sessionRef = useRef(emptySession(null));

  const startSession = useCallback((uid) => {
    endSession(sessionRef.current);
    const session = emptySession(uid);
    sessionRef.current = session;
    setData(null);
    setChapterTimestamps({});
    setPlans({});
    setPlanScreen(null);
    setResumeId(null);
    setLoadError(false);
    setSaveError(false);
    setUnsaved(false);
    setShowReset(false);
    if (!uid) return;

    session.stop = listenToUser(database, uid, SOURCES, {
      onData: (values) => {
        if (sessionRef.current !== session) return;
        session.data = values.reading;
        session.plans = values.plans;
        setData(values.reading);
        setChapterTimestamps(values.chapterTimestamps);
        setPlans(values.plans);
      },
      onFail: () => {
        if (sessionRef.current !== session) return;
        session.data = null;
        setData(null);
        setLoadError(true);
      },
    });
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthLoading(false);
      startSession(currentUser ? currentUser.uid : null);
    });

    return () => {
      unsubscribe();
      endSession(sessionRef.current);
    };
  }, [startSession]);

  // One multi-path write under the user, so related values succeed or fail together.
  // The listeners show the change at once, and undo it if the server refuses it.
  const save = useCallback((session, updates) => {
    const write = {};
    const timer = setTimeout(() => {
      session.late.add(write);
      if (sessionRef.current === session) setUnsaved(true);
    }, UNSAVED_NOTICE_MS);
    session.timers.add(timer);

    const settle = () => {
      clearTimeout(timer);
      session.timers.delete(timer);
      session.late.delete(write);
      if (sessionRef.current === session) setUnsaved(session.late.size > 0);
    };
    const failed = (e) => {
      settle();
      console.error("Save failed:", e);
      if (sessionRef.current === session) setSaveError(true);
    };
    // Resolves to whether the server took it.
    try {
      return update(ref(database, "users/" + session.uid), updates).then(
        () => { settle(); return true; },
        (e) => { failed(e); return false; }
      );
    } catch (e) {
      failed(e);
      return Promise.resolve(false);
    }
  }, []);

  // Saves a change worked out by planSync.
  const commit = useCallback((session, result) => {
    return result && Object.keys(result.updates).length ? save(session, result.updates) : Promise.resolve(false);
  }, [save]);

  const updateChapter = useCallback((bookName, chapter, delta) => {
    const session = sessionRef.current;
    if (!session.data) return;
    commit(session, markChapter(session, bookName, chapter, delta, localToday(), new Date().toISOString()));
  }, [commit]);

  // Applies an engine function to one plan and saves whatever it changed.
  const editPlan = (id, change) => {
    const session = sessionRef.current;
    const plan = session.plans[id];
    if (!session.data || !plan) return;
    const date = localToday();
    commit(session, changePlan(session.plans, id, change(plan, date), date));
  };

  const showPlanScreen = (screen) => {
    setPlanScreen(screen);
    window.scrollTo(0, 0);
  };

  const planActions = {
    show: showPlanScreen,
    check: (id, chapter, checked) => {
      const session = sessionRef.current;
      if (!session.data) return;
      commit(session, checkPlanChapter(session, id, chapter, checked, localToday(), new Date().toISOString()));
    },
    create: (plan) => {
      const session = sessionRef.current;
      if (!session.data) return Promise.resolve(false);
      const id = push(ref(database, "users/" + session.uid + "/plans")).key;
      const saved = commit(session, changePlan(session.plans, id, plan, localToday()));
      showPlanScreen(null);
      return saved;
    },
    pause: (id) => editPlan(id, pausePlan),
    resume: (id) => {
      const plan = sessionRef.current.plans[id];
      // A paused plan doesn't ask for a new date itself, so ask before resuming.
      if (plan && getPlanState(resumePlan(plan, localToday()), localToday()).needsNewFinishDate) setResumeId(id);
      else editPlan(id, resumePlan);
    },
    reopen: (id) => editPlan(id, reopenPlan),
    finish: (id) => editPlan(id, finishPlan),
    setMissedDays: (id, value) => editPlan(id, (plan) => setMissedDays(plan, value)),
    setFinishDate: (id, finishDate) => editPlan(id, (plan, date) => setFinishDate(plan, finishDate, date)),
    remove: (id) => {
      editPlan(id, () => null);
      showPlanScreen({ name: "list" });
    },
  };

  const resetAll = () => {
    const session = sessionRef.current;
    if (!session.data) return;

    setShowReset(false);
    save(session, resetReading(initData(), session.plans));
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Sign-out error:", error);
    }
  };

  if (authLoading) {
    return <StatusScreen message="Loading..." />;
  }

  if (!user) {
    return <SignInScreen />;
  }

  if (loadError) {
    return (
      <StatusScreen message="Couldn't load your data">
        <div style={{ color: C.textMid, fontSize: 13 }}>Nothing was changed. Check your connection and try again.</div>
        <div style={{ display: "flex", gap: 10 }}>
          <button onClick={handleSignOut} style={statusButtonStyle}>Sign out</button>
          <button onClick={() => startSession(user.uid)} style={statusButtonStyle}>Retry</button>
        </div>
      </StatusScreen>
    );
  }

  if (!data) {
    return <StatusScreen message="Loading your data..." />;
  }

  const overall = getOverallStats(data);
  const completedBooks = BIBLE_BOOKS.filter(b => getBookStats(data, b.name, b.chapters).read === b.chapters);

  const filteredBooks = BIBLE_BOOKS.filter((book) => {
    const matchesFilter = filter === "All" || book.testament === filter;
    const matchesSearch = book.name.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  return (
    <div style={{
      minHeight: "100vh",
      background: C.bg,
      color: C.text,
      fontFamily: "'Palatino Linotype', 'Book Antiqua', Palatino, serif",
      position: "relative",
      overflow: "hidden",
    }}>
      <div style={{
        position: "fixed", inset: 0, pointerEvents: "none", zIndex: 0,
        background: "radial-gradient(ellipse at 20% 50%, rgba(111,207,138,0.04) 0%, transparent 60%), radial-gradient(ellipse at 80% 20%, rgba(45,122,74,0.06) 0%, transparent 50%), radial-gradient(ellipse at 50% 80%, rgba(111,207,138,0.03) 0%, transparent 50%)"
      }} />

      <div style={{
        position: "fixed", left: 16, right: 16, bottom: 16, zIndex: 90, maxWidth: 440, margin: "0 auto",
        display: "flex", flexDirection: "column", gap: 8,
      }}>
        {unsaved && (
          <div role="status" style={{
            background: "#33290f", border: "1px solid rgba(212,169,74,0.5)", borderRadius: 10,
            padding: "12px 16px", fontSize: 13, color: C.ntBadgeText, boxShadow: "0 4px 24px rgba(0,0,0,0.4)",
          }}>
            Changes aren&apos;t saved yet. Keep the app open.
          </div>
        )}
        {saveError && (
          <div role="alert" style={{
            background: "#3a1f1f", border: "1px solid " + C.resetBorder, borderRadius: 10,
            padding: "12px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12,
            boxShadow: "0 4px 24px rgba(0,0,0,0.4)",
          }}>
            <span style={{ fontSize: 13, color: C.resetText }}>A change didn&apos;t save, so it was undone.</span>
            <button onClick={() => setSaveError(false)} style={{ ...statusButtonStyle, color: C.resetText, border: "1px solid " + C.resetBorder }}>Dismiss</button>
          </div>
        )}
      </div>

      <div style={{ position: "relative", zIndex: 1, maxWidth: 680, margin: "0 auto", padding: "24px 16px 40px" }}>

        <div style={{ textAlign: "center", marginBottom: 28, paddingTop: 8 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 6 }}>
            <BookOpen size={22} color={C.accent} />
            <h1 style={{ margin: 0, fontSize: 26, fontWeight: 400, letterSpacing: 3, color: C.accent, textTransform: "uppercase" }}>
              Scripture Tracker
            </h1>
          </div>
          <div style={{ width: 48, height: 1, background: "linear-gradient(90deg, transparent, " + C.accent + ", transparent)", margin: "0 auto 4px" }} />
          <p style={{ margin: 0, fontSize: 13, color: C.textMid, letterSpacing: 1 }}>Track your journey through God&apos;s Word</p>
          
          <div style={{ 
            marginTop: 16, 
            display: "flex", 
            alignItems: "center", 
            justifyContent: "center", 
            gap: 10,
            padding: "8px 16px",
            background: "rgba(22,42,28,0.4)",
            borderRadius: 20,
            border: "1px solid " + C.borderDim,
            maxWidth: "fit-content",
            margin: "16px auto 0",
          }}>
            {user.photoURL && (
              <img 
                src={user.photoURL} 
                alt={user.displayName || "User"} 
                style={{ width: 24, height: 24, borderRadius: "50%" }}
              />
            )}
            <span style={{ fontSize: 13, color: C.textMid }}>{user.displayName || user.email}</span>
            <button
              onClick={handleSignOut}
              style={{
                background: "transparent",
                border: "none",
                color: C.textDim,
                cursor: "pointer",
                padding: 4,
                display: "flex",
                alignItems: "center",
              }}
              title="Sign out"
            >
              <LogOut size={14} />
            </button>
          </div>
        </div>

        {planScreen ? (
          <PlanScreen screen={planScreen} userId={user.uid} plans={plans} today={today} actions={planActions} />
        ) : (<>
        <div style={{
          background: "linear-gradient(135deg, " + C.cardBg + " 0%, " + C.cardBgAlt + " 100%)",
          borderRadius: 14, padding: "20px 22px", marginBottom: 20,
          border: "1px solid " + C.borderAccent,
          boxShadow: "0 4px 24px rgba(0,0,0,0.3)",
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 14 }}>
            <div>
              <div style={{ fontSize: 12, color: C.textMid, letterSpacing: 1.5, textTransform: "uppercase", marginBottom: 4 }}>Overall Progress</div>
              <div style={{ fontSize: 32, fontWeight: 400, color: C.accent, lineHeight: 1.1 }}>
                {overall.totalRead}<span style={{ fontSize: 15, color: C.textDim, fontWeight: 400 }}> / {TOTAL_CHAPTERS}</span>
              </div>
              <div style={{ fontSize: 12, color: C.textDim, marginTop: 2 }}>chapters completed</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 11, color: C.textMid, letterSpacing: 1, textTransform: "uppercase", marginBottom: 2 }}>Times Read</div>
              <div style={{ fontSize: 24, color: C.accentDim, display: "flex", alignItems: "center", gap: 6 }}>
                <RotateCcw size={14} color={C.textMid} /> {overall.totalReads}
              </div>
            </div>
          </div>
          <div style={{ background: C.bg, borderRadius: 6, height: 8, overflow: "hidden" }}>
            <div style={{
              height: "100%", width: overall.pct + "%",
              background: "linear-gradient(90deg, " + C.accentDark + ", " + C.accent + ")",
              borderRadius: 6, transition: "width 0.5s ease",
            }} />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
            <span style={{ fontSize: 11, color: C.textDim }}>{overall.pct.toFixed(1)}% of the Bible</span>
            <span style={{ fontSize: 11, color: C.textDim }}>{66 - completedBooks.length} books remaining</span>
          </div>
        </div>

        <TodayCard plans={plans} today={today} actions={planActions} />

        <div style={{
          background: "linear-gradient(135deg, " + C.cardBg + " 0%, " + C.cardBgAlt + " 100%)",
          borderRadius: 14, marginBottom: 20,
          border: "1px solid " + C.borderAccent, overflow: "hidden",
        }}>
          <div onClick={() => setShowCompleted(!showCompleted)}
            style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 22px", cursor: "pointer" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Award size={18} color={C.accent} />
              <span style={{ fontSize: 14, color: C.accent, letterSpacing: 1 }}>Books Completed</span>
              <span style={{
                fontSize: 11,
                background: completedBooks.length > 0 ? "rgba(111,207,138,0.2)" : "rgba(110,180,130,0.1)",
                color: completedBooks.length > 0 ? C.accent : C.textDim,
                padding: "2px 8px", borderRadius: 10,
              }}>{completedBooks.length} / 66</span>
            </div>
            {showCompleted ? <ChevronDown size={16} color={C.textMid} /> : <ChevronRight size={16} color={C.textMid} />}
          </div>
          {showCompleted && (
            <div style={{ borderTop: "1px solid " + C.borderDim, padding: "14px 22px 18px" }}>
              {completedBooks.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: C.textDim, fontStyle: "italic" }}>No books completed yet. Keep reading!</p>
              ) : (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {completedBooks.map((book) => {
                    const stats = getBookStats(data, book.name, book.chapters);
                    return (
                      <div key={book.name} style={{
                        background: "rgba(45,122,74,0.2)", border: "1px solid " + C.borderAccent,
                        borderRadius: 20, padding: "5px 12px", display: "flex", alignItems: "center", gap: 6,
                      }}>
                        <div style={{
                          width: 14, height: 14, borderRadius: "50%",
                          background: "linear-gradient(135deg, " + C.accentDark + ", " + C.accent + ")",
                          display: "flex", alignItems: "center", justifyContent: "center",
                          fontSize: 8, color: C.bg, fontWeight: 700,
                        }}>✓</div>
                        <span style={{ fontSize: 13, color: C.text }}>{book.name}</span>
                        {stats.totalReads > book.chapters && (
                          <span style={{ fontSize: 10, color: C.textMid, display: "flex", alignItems: "center", gap: 2 }}>
                            <RotateCcw size={8} color={C.textMid} />{Math.floor(stats.totalReads / book.chapters)}×
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
          {["All", "OT", "NT"].map((f) => (
            <button key={f} onClick={() => setFilter(f)} style={{
              background: filter === f ? "rgba(111,207,138,0.15)" : "transparent",
              border: filter === f ? "1px solid rgba(111,207,138,0.4)" : "1px solid " + C.borderDim,
              color: filter === f ? C.accent : C.textDim,
              borderRadius: 20, padding: "5px 14px", fontSize: 12, letterSpacing: 1,
              cursor: "pointer", transition: "all 0.2s",
            }}>
              {f === "OT" ? "Old Testament" : f === "NT" ? "New Testament" : f}
            </button>
          ))}
          <div style={{ flex: 1, minWidth: 140 }}>
            <input type="text" placeholder="Search books..." value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: "100%", background: "rgba(22,42,28,0.6)",
                border: "1px solid " + C.borderDim, borderRadius: 20,
                padding: "5px 14px", fontSize: 12, color: C.text,
                outline: "none", boxSizing: "border-box", letterSpacing: 0.5,
              }}
            />
          </div>
          <button onClick={() => setShowReset(true)} style={{
            background: "transparent", border: "1px solid " + C.borderDim,
            color: C.textDim, borderRadius: 20, padding: "5px 10px",
            cursor: "pointer", fontSize: 12, display: "flex", alignItems: "center", gap: 4,
          }}>
            <RotateCcw size={11} /> Reset
          </button>
        </div>

        {showReset && (
          <div style={{
            position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 100,
            display: "flex", alignItems: "center", justifyContent: "center"
          }} onClick={() => setShowReset(false)}>
            <div style={{
              background: C.cardBg, border: "1px solid " + C.borderAccent, borderRadius: 14,
              padding: 28, maxWidth: 340, width: "90%", textAlign: "center"
            }} onClick={(e) => e.stopPropagation()}>
              <Award size={28} color={C.accent} style={{ marginBottom: 10 }} />
              <div style={{ fontSize: 16, color: C.accent, marginBottom: 8, fontWeight: 400 }}>Reset All Progress?</div>
              <div style={{ fontSize: 13, color: C.textMid, marginBottom: 18 }}>This will clear all your reading history. Reading plans keep their checkmarks. This action cannot be undone.</div>
              <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
                <button onClick={() => setShowReset(false)} style={{
                  background: "transparent", border: "1px solid " + C.borderAccent, color: C.textMid,
                  borderRadius: 8, padding: "7px 20px", cursor: "pointer", fontSize: 13
                }}>Cancel</button>
                <button onClick={resetAll} style={{
                  background: C.resetBg, border: "1px solid " + C.resetBorder, color: C.resetText,
                  borderRadius: 8, padding: "7px 20px", cursor: "pointer", fontSize: 13
                }}>Reset</button>
              </div>
            </div>
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {filteredBooks.map((book) => {
            const stats = getBookStats(data, book.name, book.chapters);
            const isExpanded = expandedBook === book.name;
            const isComplete = stats.read === book.chapters;
            
            return (
              <div key={book.name} style={{
                background: isComplete
                  ? "linear-gradient(135deg, " + C.cardComplete + " 0%, " + C.cardBgAlt + " 100%)"
                  : "linear-gradient(135deg, " + C.cardBg + " 0%, #142418 100%)",
                borderRadius: 10,
                border: isComplete ? "1px solid " + C.borderAccent : "1px solid " + C.borderDim,
                overflow: "hidden", transition: "border-color 0.3s",
              }}>
                <div onClick={() => setExpandedBook(isExpanded ? null : book.name)}
                  style={{ display: "flex", alignItems: "center", padding: "11px 14px", cursor: "pointer", gap: 10 }}>
                  <div style={{ width: 20, display: "flex", justifyContent: "center" }}>
                    {isComplete ? (
                      <div style={{
                        width: 18, height: 18, borderRadius: "50%",
                        background: "linear-gradient(135deg, " + C.accentDark + ", " + C.accent + ")",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: 10, color: C.bg, fontWeight: 700
                      }}>✓</div>
                    ) : (
                      isExpanded ? <ChevronDown size={16} color={C.textMid} /> : <ChevronRight size={16} color={C.textDim} />
                    )}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 2 }}>
                      <span style={{ fontSize: 14, color: isComplete ? C.accent : C.text, letterSpacing: 0.3 }}>{book.name}</span>
                      <span style={{
                        fontSize: 9,
                        color: book.testament === "NT" ? C.ntBadgeText : C.otBadgeText,
                        background: book.testament === "NT" ? C.ntBadgeBg : C.otBadgeBg,
                        padding: "1px 6px", borderRadius: 8, letterSpacing: 0.8
                      }}>{book.testament}</span>
                      {stats.totalReads > stats.read && (
                        <span style={{ fontSize: 9, color: C.textMid, display: "flex", alignItems: "center", gap: 2 }}>
                          <RotateCcw size={8} color={C.textMid} />{stats.totalReads}x
                        </span>
                      )}
                    </div>
                    <div style={{ height: 3, background: C.bg, borderRadius: 2, overflow: "hidden" }}>
                      <div style={{
                        height: "100%", width: stats.pct + "%",
                        background: isComplete
                          ? "linear-gradient(90deg, " + C.accentDark + ", " + C.accent + ")"
                          : "linear-gradient(90deg, " + C.textDim + ", " + C.textMid + ")",
                        borderRadius: 2, transition: "width 0.4s ease",
                      }} />
                    </div>
                  </div>
                  <div style={{ fontSize: 11, color: C.textDim, whiteSpace: "nowrap" }}>{stats.read}/{book.chapters}</div>
                </div>

                {isExpanded && (
                  <div style={{ padding: "0 14px 14px", borderTop: "1px solid " + C.borderDim }}>
                    <div style={{ paddingTop: 12, display: "flex", flexDirection: "column", gap: 4 }}>
                      {Array.from({ length: book.chapters }, (_, i) => i + 1).map((ch) => {
                        const count = data[book.name]?.[ch] || 0;
                        const isRead = count > 0;
                        const chapterTimestamp = chapterTimestamps[book.name]?.[ch];
                        
                        return (
                          <div key={ch} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <div style={{ 
                              width: 50, 
                              fontSize: 13, 
                              color: isRead ? C.accent : C.textDim,
                              fontWeight: isRead ? 500 : 400,
                            }}>
                              Ch {ch}
                            </div>
                            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
                              <button onClick={() => updateChapter(book.name, ch, 1)} style={{
                                width: "100%",
                                height: 36,
                                borderRadius: 7,
                                background: isRead
                                  ? (count >= 3 ? C.chapterRead3 : count >= 2 ? C.chapterRead2 : C.chapterRead1)
                                  : C.chapterUnread,
                                border: isRead ? "1px solid rgba(111,207,138,0.3)" : "1px solid rgba(111,207,138,0.1)",
                                color: isRead ? C.accent : C.textDim,
                                fontSize: 12,
                                cursor: "pointer",
                                transition: "all 0.2s",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontWeight: 500,
                              }}>
                                {count === 0 ? "Mark Read" : "Read " + count + "×"}
                              </button>
                              {chapterTimestamp && (
                                <div style={{ fontSize: 9, color: C.textDim, textAlign: "center" }}>
                                  {formatTimestamp(chapterTimestamp)}
                                </div>
                              )}
                            </div>
                            {count > 0 && (
                              <button onClick={() => updateChapter(book.name, ch, -1)} style={{
                                width: 36,
                                height: 36,
                                borderRadius: 7,
                                background: "rgba(180,80,80,0.15)",
                                border: "1px solid rgba(180,80,80,0.3)",
                                color: C.resetText,
                                cursor: "pointer",
                                fontSize: 16,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                              }}>−</button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ marginTop: 24, padding: "14px 18px", background: "rgba(22,42,28,0.4)", borderRadius: 10, border: "1px solid " + C.borderDim }}>
          <div style={{ fontSize: 11, color: C.textDim, marginBottom: 8, letterSpacing: 0.8, textTransform: "uppercase" }}>Legend</div>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            {[
              { color: C.chapterUnread, label: "Not read", border: "1px solid rgba(111,207,138,0.1)" },
              { color: C.chapterRead1, label: "Read 1×", border: "1px solid rgba(111,207,138,0.3)" },
              { color: C.chapterRead2, label: "Read 2×", border: "1px solid rgba(111,207,138,0.3)" },
              { color: C.chapterRead3, label: "Read 3×+", border: "1px solid rgba(111,207,138,0.3)" },
            ].map((item) => (
              <div key={item.label} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <div style={{ width: 16, height: 16, borderRadius: 4, background: item.color, border: item.border }} />
                <span style={{ fontSize: 11, color: C.textMid }}>{item.label}</span>
              </div>
            ))}
          </div>
        </div>
        </>)}

        {resumeId && plans[resumeId]?.status === "paused" && (
          <Modal title="Resume plan" onClose={() => setResumeId(null)}>
            <NewFinishDate plan={plans[resumeId]} today={today} action="Resume"
              onCancel={() => setResumeId(null)}
              onSubmit={(finishDate) => {
                editPlan(resumeId, (plan, date) => setFinishDate(resumePlan(plan, date), finishDate, date));
                setResumeId(null);
              }} />
          </Modal>
        )}
      </div>
    </div>
  );
}
