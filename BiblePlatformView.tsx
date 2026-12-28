import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Award,
  BookMarked,
  BookOpen,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  Flame,
  HeartHandshake,
  HelpCircle,
  Highlighter,
  Layers,
  ListChecks,
  MessageSquare,
  NotebookPen,
  Play,
  Plus,
  Search,
  Send,
  Share2,
  Sparkles,
  Square,
  Trash2,
  Trophy,
  Users,
  Video,
  Volume2,
} from 'lucide-react';
import {
  BIBLE_BOOKS,
  BIBLE_ESSENTIAL_COLLECTIONS,
  BIBLE_READING_PLANS,
  BIBLE_STUDY_COURSES,
  BIBLE_TOPICS,
  BIBLE_TRANSLATIONS,
  BIBLE_TRIVIA_QUESTIONS,
  DAILY_BREAD_VERSES,
  findBibleBook,
  OFFLINE_BIBLE_CHAPTERS,
} from '../data/bibleCatalog';
import { scanForPersonalInfoLeaks } from '../lib/privacyGuard';
import { isVerifiedFirebaseUser } from '../lib/firebase';
import {
  addBibleStudyDiscussion,
  createCommunityBibleStudy,
  createCommunityTriviaQuestion,
  deleteBibleNote,
  deleteCommunityBibleStudy,
  fetchServerTriviaLeaderboard,
  finishServerTriviaRound,
  makeBibleVerseNoteId,
  setBibleProgressItem,
  startServerTriviaRound,
  submitServerTriviaAnswer,
  subscribeBibleStudyDiscussions,
  subscribeBibleTriviaLeaderboard,
  subscribeCommunityTriviaQuestions,
  subscribeMyBibleNotes,
  subscribeMyBibleProgress,
  subscribePublicBibleStudies,
  upsertBibleNote,
} from '../lib/vibeStore';
import { apiUrl } from '../lib/apiBase';
import type {
  BibleBookMeta,
  BibleCommunityStudy,
  BibleHighlightColor,
  BibleNoteRecord,
  BiblePassageData,
  BibleProgressRecord,
  BibleStudyCourse,
  BibleStudyDiscussionComment,
  BibleTestament,
  BibleTranslationId,
  BibleTriviaCategory,
  BibleTriviaDifficulty,
  BibleTriviaQuestion,
  BibleTriviaScoreRecord,
  BibleVerseItem,
  RegisteredMember,
  VibePublicProfile,
} from '../types/vibe';
import heroBibleImg from '../assets/images/hero_bible_study_1797159030644.jpg';
import scriptureLibraryImg from '../assets/images/card_scripture_library_1797159029748.jpg';
import { HomecellHubView } from './HomecellHubView';

export type BibleSection = 'read' | 'materials' | 'trivia' | 'studies' | 'homecell';

interface BiblePlatformViewProps {
  user: User | null;
  authMember: RegisteredMember | null;
  isAdmin: boolean;
  allProfiles?: VibePublicProfile[];
  leakProtectionEnabled: boolean;
  isDataSaverActive?: boolean;
  getAuthToken?: () => Promise<string | null>;
  initialSection?: BibleSection;
  focusHomecell?: { id: string; key: number } | null;
  onChangeSection?: (section: BibleSection) => void;
  onShareVerseToFeed: (text: string) => Promise<boolean>;
  onHostBibleStudyRoom: (roomTitle: string) => Promise<void>;
  onRequireAuth: () => void;
  onNotify: (msg: string) => void;
  onReportLeak?: (
    surface: 'post' | 'status' | 'comment' | 'chat' | 'page' | 'live' | 'audit',
    categories: string,
    actionTaken: 'blocked' | 'redacted' | 'flagged',
    summary: string
  ) => void;
}

const LOCAL_NOTES_KEY = 'vibelife_bible_notes_v1';
const LOCAL_PROGRESS_KEY = 'vibelife_bible_progress_v1';
const LOCAL_SCORES_KEY = 'vibelife_bible_trivia_scores_v1';

const HIGHLIGHT_STYLES: Record<
  BibleHighlightColor,
  { label: string; rowClass: string; swatchClass: string }
> = {
  gold: {
    label: 'Gold',
    rowClass: 'bg-amber-500/12 border-amber-400/35',
    swatchClass: 'bg-amber-400',
  },
  blue: {
    label: 'Blue',
    rowClass: 'bg-blue-500/14 border-blue-400/35',
    swatchClass: 'bg-blue-400',
  },
  emerald: {
    label: 'Emerald',
    rowClass: 'bg-emerald-500/12 border-emerald-400/35',
    swatchClass: 'bg-emerald-400',
  },
  rose: {
    label: 'Rose',
    rowClass: 'bg-rose-500/12 border-rose-400/35',
    swatchClass: 'bg-rose-400',
  },
};

const TRIVIA_CATEGORIES: BibleTriviaCategory[] = [
  'All',
  'Old Testament',
  'Gospels & Jesus',
  'Prophets & Kings',
  'Parables & Miracles',
  'Apostles & Epistles',
];

function readLocalJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota issues
  }
}

function shuffleQuestions<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const BiblePlatformView: React.FC<BiblePlatformViewProps> = ({
  user,
  authMember,
  isAdmin,
  allProfiles = [],
  leakProtectionEnabled,
  isDataSaverActive = false,
  getAuthToken,
  initialSection = 'read',
  focusHomecell = null,
  onChangeSection,
  onShareVerseToFeed,
  onHostBibleStudyRoom,
  onRequireAuth,
  onNotify,
  onReportLeak,
}) => {
  const [section, setSection] = useState<BibleSection>(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const selectSection = useCallback(
    (next: BibleSection) => {
      setSection(next);
      onChangeSection?.(next);
    },
    [onChangeSection]
  );

  // ================= READER STATE =================
  const [testamentFilter, setTestamentFilter] = useState<'All' | BibleTestament>('All');
  const [selectedBookName, setSelectedBookName] = useState<string>('John');
  const [selectedChapter, setSelectedChapter] = useState<number>(3);
  const [translationId, setTranslationId] = useState<BibleTranslationId>('web');
  const [passageData, setPassageData] = useState<BiblePassageData | null>(
    OFFLINE_BIBLE_CHAPTERS['John 3'] || null
  );
  const [isLoadingPassage, setIsLoadingPassage] = useState<boolean>(false);
  const [passageError, setPassageError] = useState<string>('');

  const [scriptureSearch, setScriptureSearch] = useState('');
  const [isSearchingScripture, setIsSearchingScripture] = useState(false);
  const [searchHits, setSearchHits] = useState<
    Array<{
      reference: string;
      bookName: string;
      chapter: number;
      verse: number;
      text: string;
      translationId: string;
    }>
  >([]);
  const [searchNotice, setSearchNotice] = useState('');

  const [activeVerse, setActiveVerse] = useState<BibleVerseItem | null>(null);
  const [verseNoteDraft, setVerseNoteDraft] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);

  // Audio Read-Aloud State
  const [isSpeaking, setIsSpeaking] = useState(false);
  const speechSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;
  const readerTopRef = useRef<HTMLDivElement | null>(null);
  const passageReqSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      passageReqSeqRef.current += 1;
    };
  }, []);

  // ================= PERSONAL NOTES & PROGRESS STATE =================
  const [dbNotes, setDbNotes] = useState<BibleNoteRecord[]>([]);
  const [localNotes, setLocalNotes] = useState<BibleNoteRecord[]>(() =>
    readLocalJson<BibleNoteRecord[]>(LOCAL_NOTES_KEY, [])
  );

  const [dbProgress, setDbProgress] = useState<BibleProgressRecord[]>([]);
  const [localProgress, setLocalProgress] = useState<BibleProgressRecord[]>(() =>
    readLocalJson<BibleProgressRecord[]>(LOCAL_PROGRESS_KEY, [])
  );

  // ================= MATERIALS STATE =================
  const [materialsSubTab, setMaterialsSubTab] = useState<
    'overview' | 'plans' | 'concordance' | 'books' | 'notes'
  >('overview');
  const [dailyBreadIdx, setDailyBreadIdx] = useState(() => {
    const day = new Date().getDate();
    return day % DAILY_BREAD_VERSES.length;
  });
  const [activePlanId, setActivePlanId] = useState<string>(BIBLE_READING_PLANS[0].id);
  const [bookCatalogFilter, setBookCatalogFilter] = useState('');
  const [bookCatalogTestament, setBookCatalogTestament] = useState<'All' | BibleTestament>('All');
  const [notesFilter, setNotesFilter] = useState<'all' | 'bookmarks' | 'notes'>('all');

  // ================= TRIVIA STATE =================
  const [triviaMode, setTriviaMode] = useState<'play' | 'leaderboard' | 'create'>('play');
  const [triviaCategory, setTriviaCategory] = useState<BibleTriviaCategory>('All');
  const [triviaDifficulty, setTriviaDifficulty] = useState<'All' | BibleTriviaDifficulty>('All');
  const [communityQuestions, setCommunityQuestions] = useState<BibleTriviaQuestion[]>([]);
  const [leaderboard, setLeaderboard] = useState<BibleTriviaScoreRecord[]>([]);
  const [serverLeaderboard, setServerLeaderboard] = useState<BibleTriviaScoreRecord[]>([]);
  const [localScores, setLocalScores] = useState<BibleTriviaScoreRecord[]>(() =>
    readLocalJson<BibleTriviaScoreRecord[]>(LOCAL_SCORES_KEY, [])
  );

  const [quizDeck, setQuizDeck] = useState<BibleTriviaQuestion[]>(() =>
    shuffleQuestions(BIBLE_TRIVIA_QUESTIONS).slice(0, 10)
  );
  const [activeServerRoundId, setActiveServerRoundId] = useState<string | null>(null);
  const [isGradingTrivia, setIsGradingTrivia] = useState(false);
  const [quizIndex, setQuizIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [quizScore, setQuizScore] = useState(0);
  const [currentStreak, setCurrentStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [quizFinished, setQuizFinished] = useState(false);
  const [scoreRecorded, setScoreRecorded] = useState(false);

  // New Trivia Question Form
  const [tqCategory, setTqCategory] =
    useState<Exclude<BibleTriviaCategory, 'All'>>('Gospels & Jesus');
  const [tqDifficulty, setTqDifficulty] = useState<BibleTriviaDifficulty>('Medium');
  const [tqQuestion, setTqQuestion] = useState('');
  const [tqOptA, setTqOptA] = useState('');
  const [tqOptB, setTqOptB] = useState('');
  const [tqOptC, setTqOptC] = useState('');
  const [tqOptD, setTqOptD] = useState('');
  const [tqCorrectIndex, setTqCorrectIndex] = useState(0);
  const [tqBook, setTqBook] = useState('John');
  const [tqChapter, setTqChapter] = useState(3);
  const [tqReference, setTqReference] = useState('John 3:16');
  const [tqExplanation, setTqExplanation] = useState('');
  const [isSubmittingTq, setIsSubmittingTq] = useState(false);

  // ================= STUDIES STATE =================
  const [studiesTab, setStudiesTab] = useState<'courses' | 'community'>('courses');
  const [selectedCourseId, setSelectedCourseId] = useState<string>(BIBLE_STUDY_COURSES[0].id);
  const [selectedLessonIndex, setSelectedLessonIndex] = useState(0);

  const [communityStudies, setCommunityStudies] = useState<BibleCommunityStudy[]>([]);
  const [activeCommunityStudyId, setActiveCommunityStudyId] = useState<string | null>(null);
  const [studyDiscussions, setStudyDiscussions] = useState<BibleStudyDiscussionComment[]>([]);
  const [discussionDraft, setDiscussionDraft] = useState('');
  const [isPostingDiscussion, setIsPostingDiscussion] = useState(false);

  const [showNewStudyForm, setShowNewStudyForm] = useState(false);
  const [newStudyTitle, setNewStudyTitle] = useState('');
  const [newStudyBook, setNewStudyBook] = useState('Psalms');
  const [newStudyChapter, setNewStudyChapter] = useState(23);
  const [newStudyRef, setNewStudyRef] = useState('Psalms 23:1-6');
  const [newStudyCategory, setNewStudyCategory] = useState('Faith & Prayer');
  const [newStudySummary, setNewStudySummary] = useState('');
  const [newStudyQuestionsText, setNewStudyQuestionsText] = useState(
    'What stands out most to you in this passage?\nHow can we practice this truth together this week?'
  );
  const [isCreatingStudy, setIsCreatingStudy] = useState(false);

  const isVerifiedUser = isVerifiedFirebaseUser(user);

  // ================= FIRESTORE SUBSCRIPTIONS & SERVER LEADERBOARD =================
  useEffect(() => {
    void fetchServerTriviaLeaderboard().then(setServerLeaderboard);
  }, []);

  useEffect(() => {
    if (!isVerifiedUser) {
      setCommunityStudies([]);
      setCommunityQuestions([]);
      setLeaderboard([]);
      return;
    }
    const unsubStudies = subscribePublicBibleStudies(setCommunityStudies);
    const unsubTrivia = subscribeCommunityTriviaQuestions(setCommunityQuestions);
    const unsubBoard = subscribeBibleTriviaLeaderboard(setLeaderboard);
    return () => {
      unsubStudies();
      unsubTrivia();
      unsubBoard();
    };
  }, [isVerifiedUser]);

  useEffect(() => {
    if (!isVerifiedUser || !user) {
      setDbNotes([]);
      setDbProgress([]);
      return;
    }
    const unsubNotes = subscribeMyBibleNotes(user.uid, setDbNotes);
    const unsubProg = subscribeMyBibleProgress(user.uid, setDbProgress);
    return () => {
      unsubNotes();
      unsubProg();
    };
  }, [isVerifiedUser, user]);

  useEffect(() => {
    if (!isVerifiedUser || !activeCommunityStudyId) {
      setStudyDiscussions([]);
      return;
    }
    const unsub = subscribeBibleStudyDiscussions(activeCommunityStudyId, setStudyDiscussions);
    return () => unsub();
  }, [isVerifiedUser, activeCommunityStudyId]);

  useEffect(() => {
    if (!activeCommunityStudyId && communityStudies.length > 0) {
      setActiveCommunityStudyId(communityStudies[0].id);
    }
  }, [communityStudies, activeCommunityStudyId]);

  // Cancel speech synthesis when unmounting or switching chapters
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const stopSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }, []);

  // ================= EFFECTIVE MERGED PERSONAL DATA =================
  const allNotes = useMemo(
    () => (isVerifiedUser ? dbNotes : localNotes),
    [isVerifiedUser, dbNotes, localNotes]
  );
  const allProgress = useMemo(
    () => (isVerifiedUser ? dbProgress : localProgress),
    [isVerifiedUser, dbProgress, localProgress]
  );

  const noteByVerseKey = useMemo(() => {
    const map = new Map<string, BibleNoteRecord>();
    for (const item of allNotes) {
      map.set(makeBibleVerseNoteId(item.bookName, item.chapter, item.verse), item);
    }
    return map;
  }, [allNotes]);

  const progressMap = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const item of allProgress) {
      if (item.completed) {
        map.set(`${item.itemType}:${item.itemKey}`, true);
      }
    }
    return map;
  }, [allProgress]);

  const isCompleted = useCallback(
    (itemType: 'chapter' | 'plan_day' | 'study_lesson', itemKey: string) =>
      Boolean(progressMap.get(`${itemType}:${itemKey}`)),
    [progressMap]
  );

  const toggleProgress = useCallback(
    async (
      itemType: 'chapter' | 'plan_day' | 'study_lesson',
      itemKey: string,
      label: string
    ) => {
      const nextCompleted = !isCompleted(itemType, itemKey);
      if (isVerifiedUser && user) {
        await setBibleProgressItem(user.uid, {
          itemType,
          itemKey,
          label,
          completed: nextCompleted,
        });
      } else {
        setLocalProgress((prev) => {
          const filtered = prev.filter(
            (p) => !(p.itemType === itemType && p.itemKey === itemKey)
          );
          const next = [
            {
              id: `${itemType}_${itemKey}`,
              userId: 'local_guest',
              itemType,
              itemKey,
              label,
              completed: nextCompleted,
              updatedAtMs: Date.now(),
            },
            ...filtered,
          ];
          writeLocalJson(LOCAL_PROGRESS_KEY, next);
          return next;
        });
      }
      onNotify(
        nextCompleted ? `Marked completed: ${label}` : `Unmarked: ${label}`
      );
    },
    [isCompleted, isVerifiedUser, onNotify, user]
  );

  // ================= BIBLE CHAPTER LOADER =================
  const currentBookMeta = useMemo(
    () => findBibleBook(selectedBookName),
    [selectedBookName]
  );

  const booksForDropdown = useMemo(() => {
    if (testamentFilter === 'All') return BIBLE_BOOKS;
    return BIBLE_BOOKS.filter((b) => b.testament === testamentFilter);
  }, [testamentFilter]);

  const loadPassage = useCallback(
    async (bookName: string, chapterNum: number, transId: BibleTranslationId) => {
      stopSpeech();
      setActiveVerse(null);
      setVerseNoteDraft('');
      setPassageError('');

      const bookMeta = findBibleBook(bookName);
      const safeChapter = Math.max(1, Math.min(bookMeta.chapters, chapterNum));
      const offlineKey = `${bookMeta.name} ${safeChapter}`;
      const offlineMatch = OFFLINE_BIBLE_CHAPTERS[offlineKey];

      if (offlineMatch && transId === 'web') {
        setPassageData(offlineMatch);
      }

      const reqSeq = passageReqSeqRef.current + 1;
      passageReqSeqRef.current = reqSeq;
      setIsLoadingPassage(true);
      try {
        const res = await fetch(
          apiUrl(
            `/api/bible/passage?book=${encodeURIComponent(bookMeta.name)}&chapter=${safeChapter}&translation=${encodeURIComponent(transId)}`
          )
        );
        if (passageReqSeqRef.current !== reqSeq) return;
        const data = (await res.json().catch(() => null)) as BiblePassageData | { error?: string } | null;
        if (passageReqSeqRef.current !== reqSeq) return;
        if (res.ok && data && 'verses' in data && Array.isArray(data.verses)) {
          setPassageData(data);
        } else if (offlineMatch) {
          setPassageData(offlineMatch);
        } else {
          setPassageError(
            (data && 'error' in data && data.error) ||
              `Unable to load ${bookMeta.name} ${safeChapter} right now.`
          );
        }
      } catch {
        if (passageReqSeqRef.current !== reqSeq) return;
        if (offlineMatch) {
          setPassageData(offlineMatch);
        } else {
          setPassageError(
            `Could not fetch ${bookMeta.name} ${safeChapter}. Offline quick chapters include Genesis 1, Psalms 23, John 3, and Romans 8.`
          );
        }
      } finally {
        if (passageReqSeqRef.current === reqSeq) {
          setIsLoadingPassage(false);
        }
      }
    },
    [stopSpeech]
  );

  useEffect(() => {
    void loadPassage(selectedBookName, selectedChapter, translationId);
  }, [selectedBookName, selectedChapter, translationId, loadPassage]);

  const openBibleReference = useCallback(
    (bookName: string, chapter = 1) => {
      const bookMeta = findBibleBook(bookName);
      const safeChap = Math.max(1, Math.min(bookMeta.chapters, chapter || 1));
      setTestamentFilter('All');
      setSelectedBookName(bookMeta.name);
      setSelectedChapter(safeChap);
      selectSection('read');
      window.setTimeout(() => {
        readerTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    },
    [selectSection]
  );

  const handleToggleSpeech = () => {
    if (!speechSupported || !passageData) {
      onNotify('Audio read-aloud is not available in this browser.');
      return;
    }
    if (isSpeaking) {
      stopSpeech();
      return;
    }
    stopSpeech();
    const spokenText = `${passageData.reference}. ${passageData.verses
      .map((v) => `Verse ${v.verse}. ${v.text}`)
      .join(' ')}`;
    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.rate = 0.96;
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const handleScriptureSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = scriptureSearch.trim();
    if (!q) return;
    setIsSearchingScripture(true);
    setSearchNotice('');
    setSearchHits([]);
    try {
      const res = await fetch(
        apiUrl(
          `/api/bible/search?q=${encodeURIComponent(q)}&translation=${encodeURIComponent(translationId)}`
        )
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        if (data.passage && Array.isArray(data.passage.verses) && data.passage.verses.length > 0) {
          setPassageData(data.passage as BiblePassageData);
          const meta = findBibleBook(data.passage.bookName);
          setSelectedBookName(meta.name);
          setSelectedChapter(Number(data.passage.chapter || 1));
          setSearchNotice(`Opened ${data.passage.reference} (${translationId.toUpperCase()})`);
          return;
        }
        const hits = Array.isArray(data.verseMatches) ? data.verseMatches : [];
        setSearchHits(hits);
        if (hits.length === 0) {
          setSearchNotice(
            `No cached keyword matches for "${q}". Try a direct reference like "Psalm 23", "John 3:16", or "Romans 8:28".`
          );
        }
      }
    } catch {
      setSearchNotice('Search request failed. Try selecting a Book & Chapter directly.');
    } finally {
      setIsSearchingScripture(false);
    }
  };

  // ================= VERSE NOTE / HIGHLIGHT / BOOKMARK =================
  const handleSelectVerse = (v: BibleVerseItem) => {
    if (
      activeVerse &&
      activeVerse.bookName === v.bookName &&
      activeVerse.chapter === v.chapter &&
      activeVerse.verse === v.verse
    ) {
      setActiveVerse(null);
      return;
    }
    setActiveVerse(v);
    const existing = noteByVerseKey.get(makeBibleVerseNoteId(v.bookName, v.chapter, v.verse));
    setVerseNoteDraft(existing?.noteText || '');
  };

  const persistVerseAnnotation = async (
    v: BibleVerseItem,
    updates: {
      noteText?: string;
      highlightColor?: BibleHighlightColor | null;
      bookmarked?: boolean;
    }
  ) => {
    const noteId = makeBibleVerseNoteId(v.bookName, v.chapter, v.verse);
    const existing = noteByVerseKey.get(noteId);
    const nextNoteText =
      updates.noteText !== undefined ? updates.noteText : existing?.noteText || '';
    const nextColor =
      updates.highlightColor === null
        ? undefined
        : updates.highlightColor !== undefined
          ? updates.highlightColor
          : existing?.highlightColor;
    const nextBookmarked =
      updates.bookmarked !== undefined
        ? updates.bookmarked
        : existing?.bookmarked || false;
    const refLabel = `${v.bookName} ${v.chapter}:${v.verse}`;

    if (leakProtectionEnabled && nextNoteText.trim()) {
      const scan = scanForPersonalInfoLeaks(nextNoteText);
      if (scan.hasLeak) {
        onReportLeak?.(
          'audit',
          scan.categoriesLabel,
          'blocked',
          `Blocked personal info (${scan.categoriesLabel}) inside Bible study note on ${refLabel}.`
        );
        onNotify(`Privacy Shield blocked ${scan.categoriesLabel} in your note.`);
        return;
      }
    }

    setIsSavingNote(true);
    try {
      if (isVerifiedUser && user) {
        await upsertBibleNote(user, {
          reference: refLabel,
          bookName: v.bookName,
          chapter: v.chapter,
          verse: v.verse,
          verseText: v.text,
          noteText: nextNoteText,
          highlightColor: nextColor,
          bookmarked: nextBookmarked,
        });
      } else {
        setLocalNotes((prev) => {
          const without = prev.filter((item) => item.id !== noteId);
          const nextRecord: BibleNoteRecord = {
            id: noteId,
            userId: 'local_guest',
            reference: refLabel,
            bookName: v.bookName,
            chapter: v.chapter,
            verse: v.verse,
            verseText: v.text,
            noteText: nextNoteText.trim(),
            ...(nextColor ? { highlightColor: nextColor } : {}),
            bookmarked: nextBookmarked,
            createdAtMs: existing?.createdAtMs || Date.now(),
            updatedAtMs: Date.now(),
          };
          const next = [nextRecord, ...without];
          writeLocalJson(LOCAL_NOTES_KEY, next);
          return next;
        });
      }
      onNotify(`Saved ${refLabel}`);
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleDeleteSavedNote = async (note: BibleNoteRecord) => {
    if (isVerifiedUser && user) {
      await deleteBibleNote(user.uid, note.id);
    } else {
      setLocalNotes((prev) => {
        const next = prev.filter((item) => item.id !== note.id);
        writeLocalJson(LOCAL_NOTES_KEY, next);
        return next;
      });
    }
    onNotify(`Removed ${note.reference}`);
  };

  const handleCopyVerse = async (v: BibleVerseItem) => {
    const text = `"${v.text}" — ${v.bookName} ${v.chapter}:${v.verse} (${translationId.toUpperCase()})`;
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`Copied ${v.bookName} ${v.chapter}:${v.verse}`);
    } catch {
      onNotify('Could not access clipboard.');
    }
  };

  const handleShareVerse = async (reference: string, verseText: string) => {
    const postBody = `Daily Scripture — ${reference} (${translationId.toUpperCase()})\n\n"${verseText}"\n\n#BibleStudy #Scripture #VibeLife`;
    const ok = await onShareVerseToFeed(postBody);
    if (ok) {
      onNotify(`Shared ${reference} to VibeLife Feed!`);
    }
  };

  // ================= TRIVIA LOGIC =================
  const combinedTriviaPool = useMemo(() => {
    const merged = [...communityQuestions, ...BIBLE_TRIVIA_QUESTIONS];
    return merged.filter((q) => {
      if (triviaCategory !== 'All' && q.category !== triviaCategory) return false;
      if (triviaDifficulty !== 'All' && q.difficulty !== triviaDifficulty) return false;
      return true;
    });
  }, [communityQuestions, triviaCategory, triviaDifficulty]);

  const startTriviaRound = useCallback(
    async (
      cat: BibleTriviaCategory = triviaCategory,
      diff: 'All' | BibleTriviaDifficulty = triviaDifficulty
    ) => {
      setQuizIndex(0);
      setSelectedOption(null);
      setQuizScore(0);
      setCurrentStreak(0);
      setBestStreak(0);
      setQuizFinished(false);
      setScoreRecorded(false);
      setActiveServerRoundId(null);
      setTriviaMode('play');

      if (authMember || user) {
        const token = getAuthToken ? await getAuthToken() : null;
        const srv = await startServerTriviaRound(token, cat, diff);
        if (srv && srv.questions.length > 0) {
          setActiveServerRoundId(srv.roundId);
          setQuizDeck(srv.questions);
          return;
        }
      }

      const pool = [...communityQuestions, ...BIBLE_TRIVIA_QUESTIONS].filter((q) => {
        if (cat !== 'All' && q.category !== cat) return false;
        if (diff !== 'All' && q.difficulty !== diff) return false;
        return true;
      });
      const source = pool.length > 0 ? pool : BIBLE_TRIVIA_QUESTIONS;
      setQuizDeck(shuffleQuestions(source).slice(0, Math.min(10, source.length)));
    },
    [authMember, communityQuestions, getAuthToken, triviaCategory, triviaDifficulty, user]
  );

  useEffect(() => {
    if ((authMember || user) && section === 'trivia' && !activeServerRoundId && quizIndex === 0 && selectedOption === null && !quizFinished) {
      void startTriviaRound(triviaCategory, triviaDifficulty);
    }
  }, [authMember, user, section, activeServerRoundId, quizIndex, selectedOption, quizFinished, startTriviaRound, triviaCategory, triviaDifficulty]);

  const activeQuestion = quizDeck[quizIndex] || null;

  const handleAnswerTrivia = async (optionIdx: number) => {
    if (!activeQuestion || selectedOption !== null || isGradingTrivia) return;

    if (activeServerRoundId) {
      setIsGradingTrivia(true);
      try {
        const token = getAuthToken ? await getAuthToken() : null;
        const graded = await submitServerTriviaAnswer(
          token,
          activeServerRoundId,
          activeQuestion.id,
          optionIdx
        );
        if (graded) {
          setSelectedOption(optionIdx);
          setQuizScore(graded.score);
          setCurrentStreak(graded.currentStreak);
          setBestStreak(graded.bestStreak);
          setQuizDeck((prev) =>
            prev.map((item, idx) =>
              idx === quizIndex
                ? {
                    ...item,
                    correctIndex: graded.correctIndex,
                    explanation: graded.explanation,
                    reference: graded.reference,
                  }
                : item
            )
          );
          return;
        }
        onNotify('Trivia session expired. Starting a fresh round...');
        await startTriviaRound(triviaCategory, triviaDifficulty);
        return;
      } finally {
        setIsGradingTrivia(false);
      }
    }

    setSelectedOption(optionIdx);
    const localCorrect = typeof activeQuestion.correctIndex === 'number' ? activeQuestion.correctIndex : -1;
    if (optionIdx === localCorrect) {
      setQuizScore((s) => s + 1);
      setCurrentStreak((st) => {
        const nextSt = st + 1;
        setBestStreak((best) => Math.max(best, nextSt));
        return nextSt;
      });
    } else {
      setCurrentStreak(0);
    }
  };

  const handleNextTriviaQuestion = async () => {
    if (quizIndex + 1 < quizDeck.length) {
      setQuizIndex((idx) => idx + 1);
      setSelectedOption(null);
      return;
    }
    setQuizFinished(true);
    if (!scoreRecorded) {
      setScoreRecorded(true);
      const totalQuestions = Math.max(1, quizDeck.length);
      if (activeServerRoundId) {
        const token = getAuthToken ? await getAuthToken() : null;
        const verifiedRecord = await finishServerTriviaRound(token, activeServerRoundId);
        setActiveServerRoundId(null);
        if (verifiedRecord) {
          setQuizScore(verifiedRecord.score);
          setBestStreak(verifiedRecord.streakBest);
          const refreshed = await fetchServerTriviaLeaderboard();
          setServerLeaderboard(refreshed);
          return;
        }
      }
      setLocalScores((prev) => {
        const entry: BibleTriviaScoreRecord = {
          id: `local_score_${Date.now()}`,
          userId: authMember?.uid || 'guest',
          userName: authMember?.displayName || 'Guest Scholar',
          userInitials: authMember?.initials || 'GS',
          category: triviaCategory,
          difficulty: triviaDifficulty,
          score: quizScore,
          totalQuestions,
          streakBest: bestStreak,
          visibility: 'public',
          createdAtMs: Date.now(),
        };
        const next = [entry, ...prev].slice(0, 20);
        writeLocalJson(LOCAL_SCORES_KEY, next);
        return next;
      });
    }
  };

  const handleSubmitTriviaQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!isVerifiedUser) {
      onNotify('Please verify your email address before submitting community trivia.');
      return;
    }
    const combinedText = `${tqQuestion} ${tqOptA} ${tqOptB} ${tqOptC} ${tqOptD} ${tqExplanation}`;
    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(combinedText);
      if (scan.hasLeak) {
        onReportLeak?.(
          'post',
          scan.categoriesLabel,
          'blocked',
          `Blocked personal info (${scan.categoriesLabel}) from Bible Trivia submission.`
        );
        onNotify(`Privacy Shield blocked ${scan.categoriesLabel}.`);
        return;
      }
    }
    if (
      tqQuestion.trim().length < 8 ||
      !tqOptA.trim() ||
      !tqOptB.trim() ||
      !tqOptC.trim() ||
      !tqOptD.trim() ||
      tqExplanation.trim().length < 5
    ) {
      onNotify('Complete the question, all 4 options, reference, and explanation.');
      return;
    }
    setIsSubmittingTq(true);
    try {
      const createdId = await createCommunityTriviaQuestion(user, {
        category: tqCategory,
        difficulty: tqDifficulty,
        question: tqQuestion,
        options: [tqOptA, tqOptB, tqOptC, tqOptD],
        correctIndex: tqCorrectIndex,
        reference: tqReference,
        book: tqBook,
        chapter: tqChapter,
        explanation: tqExplanation,
      });
      if (createdId) {
        setTqQuestion('');
        setTqOptA('');
        setTqOptB('');
        setTqOptC('');
        setTqOptD('');
        setTqExplanation('');
        onNotify('Trivia question added to the community deck!');
        setTriviaMode('play');
      } else {
        onNotify('Could not save trivia question.');
      }
    } finally {
      setIsSubmittingTq(false);
    }
  };

  // ================= BIBLE STUDIES LOGIC =================
  const activeCourse: BibleStudyCourse = useMemo(
    () =>
      BIBLE_STUDY_COURSES.find((c) => c.id === selectedCourseId) ||
      BIBLE_STUDY_COURSES[0],
    [selectedCourseId]
  );

  const activeLesson =
    activeCourse.lessons[selectedLessonIndex] || activeCourse.lessons[0];

  const activeCommunityStudy = useMemo(
    () =>
      communityStudies.find((s) => s.id === activeCommunityStudyId) ||
      communityStudies[0] ||
      null,
    [communityStudies, activeCommunityStudyId]
  );

  const handleCreateCommunityStudy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!isVerifiedUser) {
      onNotify('Please verify your email address before publishing a Bible Study.');
      return;
    }
    const questions = newStudyQuestionsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (newStudyTitle.trim().length < 3 || newStudySummary.trim().length < 5 || questions.length === 0) {
      onNotify('Enter a title, summary, and at least one discussion question.');
      return;
    }
    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(
        `${newStudyTitle} ${newStudySummary} ${questions.join(' ')}`
      );
      if (scan.hasLeak) {
        onReportLeak?.(
          'post',
          scan.categoriesLabel,
          'blocked',
          `Blocked personal info (${scan.categoriesLabel}) from Community Bible Study.`
        );
        onNotify(`Privacy Shield blocked ${scan.categoriesLabel}.`);
        return;
      }
    }
    setIsCreatingStudy(true);
    try {
      const id = await createCommunityBibleStudy(user, {
        title: newStudyTitle,
        passageRef: newStudyRef,
        book: newStudyBook,
        chapter: newStudyChapter,
        category: newStudyCategory,
        summary: newStudySummary,
        questions,
      });
      if (id) {
        setActiveCommunityStudyId(id);
        setShowNewStudyForm(false);
        setNewStudyTitle('');
        setNewStudySummary('');
        setStudiesTab('community');
        onNotify('Community Bible Study published!');
      }
    } finally {
      setIsCreatingStudy(false);
    }
  };

  const handlePublishLessonAsCommunityStudy = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!isVerifiedUser) {
      onNotify('Please verify your email address before opening a community study thread.');
      return;
    }
    const id = await createCommunityBibleStudy(user, {
      title: `${activeCourse.title}: ${activeLesson.title}`,
      passageRef: activeLesson.reference,
      book: activeLesson.book,
      chapter: activeLesson.chapter,
      category: activeCourse.category,
      summary: `${activeLesson.historicalContext} Key Verse: "${activeLesson.keyVerseText}"`,
      questions: activeLesson.discussionQuestions,
    });
    if (id) {
      setActiveCommunityStudyId(id);
      setStudiesTab('community');
      onNotify('Opened live community discussion thread for this lesson!');
    }
  };

  const handlePostDiscussion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!isVerifiedUser) {
      onNotify('Please verify your email address before posting in Bible Study discussions.');
      return;
    }
    if (!activeCommunityStudy) return;
    const text = discussionDraft.trim();
    if (!text) return;
    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(text);
      if (scan.hasLeak) {
        onReportLeak?.(
          'comment',
          scan.categoriesLabel,
          'blocked',
          `Blocked personal info (${scan.categoriesLabel}) in Bible Study discussion.`
        );
        onNotify(`Privacy Shield blocked ${scan.categoriesLabel}.`);
        return;
      }
    }
    setIsPostingDiscussion(true);
    try {
      await addBibleStudyDiscussion(user, activeCommunityStudy.id, text);
      setDiscussionDraft('');
    } finally {
      setIsPostingDiscussion(false);
    }
  };

  // ================= FILTERED MATERIALS =================
  const filteredBooks = useMemo(() => {
    const q = bookCatalogFilter.trim().toLowerCase();
    return BIBLE_BOOKS.filter((b) => {
      if (bookCatalogTestament !== 'All' && b.testament !== bookCatalogTestament) {
        return false;
      }
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.division.toLowerCase().includes(q) ||
        b.summary.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q)
      );
    });
  }, [bookCatalogFilter, bookCatalogTestament]);

  const filteredSavedNotes = useMemo(() => {
    return allNotes.filter((n) => {
      if (notesFilter === 'bookmarks') return n.bookmarked;
      if (notesFilter === 'notes') return n.noteText.trim().length > 0;
      return n.bookmarked || n.noteText.trim().length > 0 || Boolean(n.highlightColor);
    });
  }, [allNotes, notesFilter]);

  const currentDailyBread =
    DAILY_BREAD_VERSES[dailyBreadIdx] || DAILY_BREAD_VERSES[0];

  const completedChaptersCount = useMemo(
    () => allProgress.filter((p) => p.completed && p.itemType === 'chapter').length,
    [allProgress]
  );

  const completedStudyStepsCount = useMemo(
    () =>
      allProgress.filter(
        (p) =>
          p.completed &&
          (p.itemType === 'plan_day' || p.itemType === 'study_lesson')
      ).length,
    [allProgress]
  );

  const displayedLeaderboard = useMemo(() => {
    const merged = new Map<string, BibleTriviaScoreRecord>();
    for (const item of [...serverLeaderboard, ...leaderboard]) {
      merged.set(item.id, item);
    }
    const list = Array.from(merged.values()).sort((a, b) => {
      const pctA = a.totalQuestions > 0 ? a.score / a.totalQuestions : 0;
      const pctB = b.totalQuestions > 0 ? b.score / b.totalQuestions : 0;
      if (pctB !== pctA) return pctB - pctA;
      if (b.score !== a.score) return b.score - a.score;
      return b.streakBest - a.streakBest;
    });
    return list.length > 0 ? list : localScores;
  }, [serverLeaderboard, leaderboard, localScores]);

  return (
    <div ref={readerTopRef} className="space-y-5">
      {/* Top Bible Platform Header & Sub-Navigation */}
      <section className="bg-[#0B1220] border border-[#1C2942] rounded-2xl overflow-hidden">
        <div className="relative h-40 sm:h-48 overflow-hidden">
          <img
            src={heroBibleImg}
            alt="Open Bible and study notebook"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B1220] via-[#0B1220]/75 to-[#080E1A]/35" />
          <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#F5C542]">
                VibeLife Scripture &amp; Study Hub
              </div>
              <h1 className="font-display font-extrabold text-xl sm:text-2xl text-[#F4F6FB]">
                Holy Bible, Biblical Materials, Trivia &amp; Studies
              </h1>
              <p className="text-xs text-[#C7D4EA] max-w-2xl">
                Read all 66 books across 4 translations, explore reading plans and topical concordances, test your Scripture knowledge in Trivia, and lead live group Bible studies.
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-mono-tabular text-[#C7D4EA] bg-[#0B1220]/85 border border-[#1C2942] rounded-xl px-3.5 py-2">
              <div>
                <div className="text-[10px] text-[#8EA3C7]">Books</div>
                <div className="font-bold text-[#F4F6FB]">66</div>
              </div>
              <div className="h-6 w-px bg-[#1C2942]" />
              <div>
                <div className="text-[10px] text-[#8EA3C7]">Chapters Read</div>
                <div className="font-bold text-emerald-400">{completedChaptersCount}</div>
              </div>
              <div className="h-6 w-px bg-[#1C2942]" />
              <div>
                <div className="text-[10px] text-[#8EA3C7]">Saved Notes</div>
                <div className="font-bold text-[#F5C542]">{allNotes.length}</div>
              </div>
            </div>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-[#1C2942] flex flex-wrap items-center gap-2 bg-[#0B1220]">
          {(
            [
              { id: 'read', label: 'Read Bible', icon: BookOpen },
              { id: 'materials', label: 'Biblical Materials', icon: Layers },
              { id: 'trivia', label: 'Bible Trivia', icon: Award },
              { id: 'studies', label: 'Bible Studies', icon: Users },
              { id: 'homecell', label: 'HOMECELL', icon: HeartHandshake },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectSection(item.id)}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#131C30] border border-[#1C2942] text-[#8EA3C7] hover:text-[#F4F6FB] hover:border-[#3B82F6]/60'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ==================== 1. SCRIPTURE READER ==================== */}
      {section === 'read' && (
        <div className="space-y-4">
          {/* Reader Controls */}
          <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 space-y-3.5">
            <form onSubmit={handleScriptureSearch} className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-[#64789C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={scriptureSearch}
                  onChange={(e) => setScriptureSearch(e.target.value)}
                  placeholder='Jump to verse (e.g. "John 3:16", "Psalm 23") or search keyword...'
                  className="w-full min-h-[40px] pl-10 pr-3 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs text-[#F4F6FB] placeholder:text-[#64789C] outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={isSearchingScripture}
                className="min-h-[40px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{isSearchingScripture ? 'Searching...' : 'Find Scripture'}</span>
              </button>
            </form>

            {searchNotice && (
              <div className="text-xs text-[#C7D4EA] bg-[#131C30] border border-[#1C2942] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span>{searchNotice}</span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchNotice('');
                    setSearchHits([]);
                  }}
                  className="text-[11px] text-[#3B82F6] font-semibold cursor-pointer"
                >
                  Clear
                </button>
              </div>
            )}

            {searchHits.length > 0 && (
              <div className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3 space-y-2 max-h-64 overflow-y-auto">
                <div className="text-[11px] font-semibold text-[#8EA3C7]">
                  Matching Verses ({searchHits.length})
                </div>
                {searchHits.map((hit, idx) => (
                  <button
                    key={`${hit.reference}_${idx}`}
                    type="button"
                    onClick={() => {
                      openBibleReference(hit.bookName, hit.chapter);
                      setSearchHits([]);
                    }}
                    className="w-full text-left p-2.5 rounded-xl bg-[#0B1220] border border-[#1C2942] hover:border-[#3B82F6] transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-bold text-[#F5C542]">{hit.reference}</div>
                    <div className="text-xs text-[#C7D4EA] mt-0.5 line-clamp-2">{hit.text}</div>
                  </button>
                ))}
              </div>
            )}

            {/* Book, Chapter & Translation Controls */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
              <div className="md:col-span-3 flex items-center gap-1 bg-[#131C30] border border-[#1C2942] rounded-xl p-1">
                {(['All', 'Old', 'New'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setTestamentFilter(t);
                      if (t !== 'All') {
                        const firstInT = BIBLE_BOOKS.find((b) => b.testament === t);
                        if (firstInT && currentBookMeta.testament !== t) {
                          setSelectedBookName(firstInT.name);
                          setSelectedChapter(1);
                        }
                      }
                    }}
                    className={`flex-1 min-h-[32px] rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                      testamentFilter === t
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[#8EA3C7] hover:text-white'
                    }`}
                  >
                    {t === 'All' ? 'All 66' : `${t} T.`}
                  </button>
                ))}
              </div>

              <div className="md:col-span-4">
                <select
                  aria-label="Select Bible book"
                  value={currentBookMeta.name}
                  onChange={(e) => {
                    setSelectedBookName(e.target.value);
                    setSelectedChapter(1);
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs font-semibold text-[#F4F6FB] outline-none"
                >
                  {booksForDropdown.map((b) => (
                    <option key={b.id} value={b.name}>
                      {b.name} ({b.chapters} ch)
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3 flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous chapter"
                  disabled={selectedChapter <= 1}
                  onClick={() => setSelectedChapter((c) => Math.max(1, c - 1))}
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[#C7D4EA] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  aria-label="Select chapter"
                  value={selectedChapter}
                  onChange={(e) => setSelectedChapter(Number(e.target.value))}
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs font-semibold font-mono-tabular text-[#F4F6FB] outline-none"
                >
                  {Array.from({ length: currentBookMeta.chapters }, (_, i) => i + 1).map(
                    (num) => (
                      <option key={num} value={num}>
                        Chapter {num}
                      </option>
                    )
                  )}
                </select>
                <button
                  type="button"
                  aria-label="Next chapter"
                  disabled={selectedChapter >= currentBookMeta.chapters}
                  onClick={() =>
                    setSelectedChapter((c) => Math.min(currentBookMeta.chapters, c + 1))
                  }
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[#C7D4EA] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="md:col-span-2">
                <select
                  aria-label="Select translation"
                  value={translationId}
                  onChange={(e) =>
                    setTranslationId(e.target.value as BibleTranslationId)
                  }
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs font-bold text-[#F5C542] outline-none"
                >
                  {BIBLE_TRANSLATIONS.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.code}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Book Context Summary + Chapter Actions */}
            <div className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#8EA3C7]">
                  <span className="font-semibold text-[#F5C542]">
                    {currentBookMeta.testament} Testament · {currentBookMeta.division}
                  </span>
                  <span>·</span>
                  <span>Author: {currentBookMeta.author}</span>
                  <span>·</span>
                  <span>{currentBookMeta.era}</span>
                </div>
                <p className="text-xs text-[#C7D4EA] leading-relaxed">
                  {currentBookMeta.summary}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {speechSupported && (
                  <button
                    type="button"
                    onClick={handleToggleSpeech}
                    className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                      isSpeaking
                        ? 'bg-rose-500/20 border border-rose-500/40 text-rose-200'
                        : 'bg-[#0B1220] border border-[#1C2942] hover:border-[#3B82F6] text-[#F4F6FB]'
                    }`}
                  >
                    {isSpeaking ? (
                      <>
                        <Square className="w-3.5 h-3.5" />
                        <span>Stop Audio</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5 text-[#3B82F6]" />
                        <span>Listen</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    toggleProgress(
                      'chapter',
                      `${currentBookMeta.id}_${selectedChapter}`,
                      `${currentBookMeta.name} ${selectedChapter}`
                    )
                  }
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    isCompleted('chapter', `${currentBookMeta.id}_${selectedChapter}`)
                      ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300'
                      : 'bg-[#0B1220] border border-[#1C2942] hover:border-emerald-400/50 text-[#C7D4EA]'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {isCompleted('chapter', `${currentBookMeta.id}_${selectedChapter}`)
                      ? 'Chapter Read'
                      : 'Mark Read'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Scripture Passage Content */}
          <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1C2942]">
              <div>
                <h2 className="font-display font-extrabold text-xl text-[#F4F6FB]">
                  {passageData?.reference || `${currentBookMeta.name} ${selectedChapter}`}
                </h2>
                <div className="text-xs text-[#8EA3C7]">
                  {passageData?.translationName ||
                    BIBLE_TRANSLATIONS.find((t) => t.id === translationId)?.name}
                </div>
              </div>
              <div className="text-[11px] text-[#8EA3C7]">
                Tap any verse to highlight, bookmark, write a note, or share
              </div>
            </div>

            {isLoadingPassage && !passageData && (
              <div className="py-12 text-center text-xs text-[#8EA3C7]">
                Loading Scripture chapter...
              </div>
            )}

            {passageError && !isLoadingPassage && (
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-2">
                <p>{passageError}</p>
                <div className="flex flex-wrap gap-2">
                  {Object.keys(OFFLINE_BIBLE_CHAPTERS).map((key) => {
                    const ch = OFFLINE_BIBLE_CHAPTERS[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => openBibleReference(ch.bookName, ch.chapter)}
                        className="min-h-[34px] px-3 rounded-lg bg-[#131C30] border border-[#1C2942] text-xs font-semibold text-[#F4F6FB] cursor-pointer"
                      >
                        Open {key}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {passageData && (
              <div className="space-y-1.5">
                {passageData.verses.map((v) => {
                  const noteRecord = noteByVerseKey.get(
                    makeBibleVerseNoteId(v.bookName, v.chapter, v.verse)
                  );
                  const isSelected =
                    activeVerse?.bookName === v.bookName &&
                    activeVerse?.chapter === v.chapter &&
                    activeVerse?.verse === v.verse;
                  const hl = noteRecord?.highlightColor
                    ? HIGHLIGHT_STYLES[noteRecord.highlightColor]
                    : null;

                  return (
                    <div
                      key={`${v.bookName}_${v.chapter}_${v.verse}`}
                      className={`rounded-xl border transition-colors ${
                        isSelected
                          ? 'bg-[#192642] border-[#3B82F6]'
                          : hl
                            ? hl.rowClass
                            : 'bg-transparent border-transparent hover:bg-[#131C30]/80 hover:border-[#1C2942]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectVerse(v)}
                        className="w-full text-left px-3 py-2.5 flex items-start gap-3 cursor-pointer"
                      >
                        <span className="font-mono-tabular text-xs font-bold text-[#F5C542] pt-0.5 w-7 shrink-0 text-right">
                          {v.verse}
                        </span>
                        <span className="flex-1 text-[15px] leading-relaxed text-[#F4F6FB]">
                          {v.text}
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0 pt-0.5">
                          {noteRecord?.bookmarked && (
                            <Bookmark className="w-3.5 h-3.5 text-[#F5C542] fill-[#F5C542]" />
                          )}
                          {noteRecord?.noteText && (
                            <NotebookPen className="w-3.5 h-3.5 text-[#3B82F6]" />
                          )}
                        </span>
                      </button>

                      {isSelected && (
                        <div className="px-3 pb-3 pt-2 border-t border-[#1C2942] space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-[#8EA3C7] inline-flex items-center gap-1 mr-1">
                                <Highlighter className="w-3.5 h-3.5" />
                                Highlight:
                              </span>
                              {(Object.keys(HIGHLIGHT_STYLES) as BibleHighlightColor[]).map(
                                (colorKey) => {
                                  const spec = HIGHLIGHT_STYLES[colorKey];
                                  const activeColor = noteRecord?.highlightColor === colorKey;
                                  return (
                                    <button
                                      key={colorKey}
                                      type="button"
                                      onClick={() =>
                                        persistVerseAnnotation(v, {
                                          highlightColor: activeColor ? null : colorKey,
                                        })
                                      }
                                      className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                                        activeColor
                                          ? 'border-white bg-[#131C30] text-white'
                                          : 'border-[#1C2942] bg-[#0B1220] text-[#C7D4EA] hover:border-[#3B82F6]'
                                      }`}
                                    >
                                      <span
                                        className={`w-2.5 h-2.5 rounded-full ${spec.swatchClass}`}
                                      />
                                      <span>{spec.label}</span>
                                    </button>
                                  );
                                }
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  persistVerseAnnotation(v, {
                                    bookmarked: !noteRecord?.bookmarked,
                                  })
                                }
                                className={`min-h-[34px] px-3 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                                  noteRecord?.bookmarked
                                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                                    : 'bg-[#0B1220] border-[#1C2942] text-[#C7D4EA] hover:border-amber-400/50'
                                }`}
                              >
                                <Bookmark className="w-3.5 h-3.5" />
                                <span>
                                  {noteRecord?.bookmarked ? 'Bookmarked' : 'Bookmark'}
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleCopyVerse(v)}
                                className="min-h-[34px] px-3 rounded-lg bg-[#0B1220] border border-[#1C2942] hover:border-[#3B82F6] text-[11px] font-semibold text-[#C7D4EA] inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  handleShareVerse(
                                    `${v.bookName} ${v.chapter}:${v.verse}`,
                                    v.text
                                  )
                                }
                                className="min-h-[34px] px-3 rounded-lg bg-[#2563EB] hover:bg-[#3B82F6] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Share2 className="w-3.5 h-3.5" />
                                <span>Share to Feed</span>
                              </button>
                            </div>
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={verseNoteDraft}
                              onChange={(e) => setVerseNoteDraft(e.target.value)}
                              placeholder={`Write a personal study note on ${v.bookName} ${v.chapter}:${v.verse}...`}
                              className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#0B1220] border border-[#1C2942] focus:border-[#3B82F6] text-xs text-[#F4F6FB] placeholder:text-[#64789C] outline-none"
                            />
                            <button
                              type="button"
                              disabled={isSavingNote}
                              onClick={() =>
                                persistVerseAnnotation(v, {
                                  noteText: verseNoteDraft,
                                })
                              }
                              className="min-h-[38px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#07111E] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{isSavingNote ? 'Saving...' : 'Save Note'}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Chapter Footer Navigation */}
            <div className="pt-4 border-t border-[#1C2942] flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={selectedChapter <= 1}
                onClick={() => setSelectedChapter((c) => Math.max(1, c - 1))}
                className="min-h-[40px] px-4 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-semibold text-[#F4F6FB] inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Previous Chapter</span>
              </button>
              <button
                type="button"
                disabled={selectedChapter >= currentBookMeta.chapters}
                onClick={() =>
                  setSelectedChapter((c) => Math.min(currentBookMeta.chapters, c + 1))
                }
                className="min-h-[40px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <span>Next Chapter</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 2. BIBLICAL MATERIALS ==================== */}
      {section === 'materials' && (
        <div className="space-y-4">
          {/* Sub-tabs */}
          <div className="flex flex-wrap items-center gap-2 bg-[#0B1220] border border-[#1C2942] rounded-2xl p-3">
            {(
              [
                { id: 'overview', label: 'Daily Bread & Essentials' },
                { id: 'plans', label: 'Reading Plans' },
                { id: 'concordance', label: 'Topical Concordance' },
                { id: 'books', label: 'All 66 Books Guide' },
                { id: 'notes', label: `My Notes & Bookmarks (${allNotes.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMaterialsSubTab(tab.id)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  materialsSubTab === tab.id
                    ? 'bg-[#192642] text-[#F4F6FB] border border-[#3B82F6]'
                    : 'bg-[#131C30] border border-[#1C2942] text-[#8EA3C7] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {materialsSubTab === 'overview' && (
            <div className="space-y-4">
              {/* Daily Bread Card */}
              <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#F5C542]">
                      Daily Bread Scripture Reflection
                    </div>
                    <h2 className="font-display font-bold text-lg text-[#F4F6FB]">
                      {currentDailyBread.reference}
                    </h2>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setDailyBreadIdx(
                          (idx) =>
                            (idx - 1 + DAILY_BREAD_VERSES.length) %
                            DAILY_BREAD_VERSES.length
                        )
                      }
                      aria-label="Previous daily verse"
                      className="min-w-[36px] min-h-[36px] rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[#C7D4EA] flex items-center justify-center cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDailyBreadIdx((idx) => (idx + 1) % DAILY_BREAD_VERSES.length)
                      }
                      aria-label="Next daily verse"
                      className="min-w-[36px] min-h-[36px] rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[#C7D4EA] flex items-center justify-center cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <blockquote className="text-base sm:text-lg font-medium text-[#F4F6FB] leading-relaxed bg-[#131C30] border border-[#1C2942] rounded-xl p-4">
                  “{currentDailyBread.text}”
                </blockquote>
                <p className="text-xs text-[#C7D4EA] leading-relaxed">
                  {currentDailyBread.reflection}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openBibleReference(
                        currentDailyBread.book,
                        currentDailyBread.chapter
                      )
                    }
                    className="min-h-[40px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>Read Full Chapter</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleShareVerse(
                        currentDailyBread.reference,
                        currentDailyBread.text
                      )
                    }
                    className="min-h-[40px] px-4 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[#F4F6FB] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-4 h-4 text-[#00D2FF]" />
                    <span>Share to VibeLife Feed</span>
                  </button>
                </div>
              </div>

              {/* Essential Biblical Reference Collections */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {BIBLE_ESSENTIAL_COLLECTIONS.map((col) => (
                  <div
                    key={col.id}
                    className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display font-bold text-base text-[#F4F6FB]">
                          {col.title}
                        </h3>
                        <p className="text-xs text-[#8EA3C7]">{col.subtitle}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openBibleReference(col.book, col.chapter)}
                        className="min-h-[34px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[11px] font-semibold text-[#3B82F6] shrink-0 cursor-pointer"
                      >
                        Read {col.book} {col.chapter}
                      </button>
                    </div>
                    <ul className="space-y-1.5">
                      {col.items.map((item) => (
                        <li
                          key={item.label}
                          className="flex items-center justify-between gap-2 text-xs bg-[#131C30] border border-[#1C2942] rounded-xl px-3 py-2"
                        >
                          <span className="text-[#F4F6FB]">{item.label}</span>
                          <span className="font-mono-tabular text-[11px] text-[#F5C542] shrink-0">
                            {item.ref}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}

          {materialsSubTab === 'plans' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {BIBLE_READING_PLANS.map((plan) => {
                  const doneCount = plan.days.filter((d) =>
                    isCompleted('plan_day', `${plan.id}_d${d.day}`)
                  ).length;
                  const active = activePlanId === plan.id;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setActivePlanId(plan.id)}
                      className={`text-left p-4 rounded-2xl border transition-colors cursor-pointer space-y-2 ${
                        active
                          ? 'bg-[#192642] border-[#3B82F6]'
                          : 'bg-[#0B1220] border-[#1C2942] hover:border-[#3B82F6]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#F5C542]">
                        <span>{plan.durationDays} Days</span>
                        <span>
                          {doneCount} / {plan.durationDays} done
                        </span>
                      </div>
                      <div className="font-display font-bold text-sm text-[#F4F6FB]">
                        {plan.title}
                      </div>
                      <p className="text-xs text-[#8EA3C7]">{plan.subtitle}</p>
                    </button>
                  );
                })}
              </div>

              {(() => {
                const plan =
                  BIBLE_READING_PLANS.find((p) => p.id === activePlanId) ||
                  BIBLE_READING_PLANS[0];
                return (
                  <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1C2942]">
                      <div>
                        <h3 className="font-display font-bold text-lg text-[#F4F6FB]">
                          {plan.title}
                        </h3>
                        <p className="text-xs text-[#8EA3C7]">{plan.subtitle}</p>
                      </div>
                      <span className="text-xs font-mono-tabular text-emerald-400 font-semibold">
                        {
                          plan.days.filter((d) =>
                            isCompleted('plan_day', `${plan.id}_d${d.day}`)
                          ).length
                        }{' '}
                        / {plan.durationDays} Completed
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {plan.days.map((d) => {
                        const key = `${plan.id}_d${d.day}`;
                        const done = isCompleted('plan_day', key);
                        return (
                          <div
                            key={key}
                            className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                              done
                                ? 'bg-emerald-500/10 border-emerald-500/35'
                                : 'bg-[#131C30] border-[#1C2942]'
                            }`}
                          >
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-mono-tabular font-bold text-[#F5C542]">
                                  Day {d.day}
                                </span>
                                <span className="font-semibold text-[#F4F6FB]">
                                  {d.title}
                                </span>
                                <span className="text-[#8EA3C7]">· {d.reference}</span>
                              </div>
                              <p className="text-xs text-[#C7D4EA]">
                                Reflection: {d.focusQuestion}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => openBibleReference(d.book, d.chapter)}
                                className="min-h-[38px] px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <BookOpen className="w-3.5 h-3.5" />
                                <span>Read</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  toggleProgress(
                                    'plan_day',
                                    key,
                                    `${plan.title} · Day ${d.day}`
                                  )
                                }
                                className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                                  done
                                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                                    : 'bg-[#0B1220] border-[#1C2942] text-[#C7D4EA] hover:border-emerald-400/50'
                                }`}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{done ? 'Done' : 'Complete'}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {materialsSubTab === 'concordance' && (
            <div className="space-y-4">
              <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12">
                <div className="md:col-span-5 relative aspect-[4/3] md:aspect-auto">
                  <img
                    src={scriptureLibraryImg}
                    alt="Biblical concordance and theological reference library"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="md:col-span-7 p-5 flex flex-col justify-center space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#F5C542]">
                    Topical Biblical Concordance
                  </div>
                  <h3 className="font-display font-extrabold text-lg text-[#F4F6FB]">
                    Find Scripture Promises by Life Theme
                  </h3>
                  <p className="text-xs text-[#C7D4EA] leading-relaxed">
                    Browse curated Biblical passages organized around faith, peace, wisdom, love, salvation, and prayer. Click any reference to open the full chapter in the Scripture Reader.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {BIBLE_TOPICS.map((topic) => (
                  <div
                    key={topic.id}
                    className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 space-y-3"
                  >
                    <div>
                      <div className="text-[11px] font-semibold text-[#3B82F6]">
                        {topic.category}
                      </div>
                      <h4 className="font-display font-bold text-base text-[#F4F6FB]">
                        {topic.title}
                      </h4>
                      <p className="text-xs text-[#8EA3C7] mt-1">{topic.summary}</p>
                    </div>
                    <div className="space-y-2">
                      {topic.references.map((item) => (
                        <button
                          key={item.ref}
                          type="button"
                          onClick={() => openBibleReference(item.book, item.chapter)}
                          className="w-full text-left p-2.5 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#F5C542]">
                              {item.ref}
                            </span>
                            <span className="text-[11px] text-[#3B82F6] font-semibold">
                              Open Chapter
                            </span>
                          </div>
                          <div className="text-xs text-[#C7D4EA] mt-0.5">
                            {item.preview}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {materialsSubTab === 'books' && (
            <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="text"
                  value={bookCatalogFilter}
                  onChange={(e) => setBookCatalogFilter(e.target.value)}
                  placeholder="Filter books by name, division, author, or theme..."
                  className="flex-1 min-w-[220px] min-h-[40px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs text-[#F4F6FB] placeholder:text-[#64789C] outline-none"
                />
                <div className="flex items-center gap-1 bg-[#131C30] border border-[#1C2942] rounded-xl p-1">
                  {(['All', 'Old', 'New'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setBookCatalogTestament(t)}
                      className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                        bookCatalogTestament === t
                          ? 'bg-[#2563EB] text-white'
                          : 'text-[#8EA3C7] hover:text-white'
                      }`}
                    >
                      {t === 'All' ? 'All (66)' : `${t} (${t === 'Old' ? 39 : 27})`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredBooks.map((book: BibleBookMeta) => (
                  <div
                    key={book.id}
                    className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3.5 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-bold text-sm text-[#F4F6FB]">
                          {book.name}
                        </span>
                        <span className="font-mono-tabular text-[11px] text-[#F5C542]">
                          {book.chapters} {book.chapters === 1 ? 'chapter' : 'chapters'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#8EA3C7]">
                        {book.testament} Testament · {book.division} · {book.author}
                      </div>
                      <p className="text-xs text-[#C7D4EA] leading-relaxed">
                        {book.summary}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1C2942]">
                      <span className="text-[11px] text-[#8EA3C7]">
                        Key: <span className="text-[#F4F6FB] font-medium">{book.keyVerseRef}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => openBibleReference(book.name, 1)}
                        className="min-h-[34px] px-3 rounded-lg bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold cursor-pointer"
                      >
                        Read Ch. 1
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {materialsSubTab === 'notes' && (
            <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display font-bold text-base text-[#F4F6FB]">
                  Saved Bookmarks, Highlights &amp; Study Notes
                </h3>
                <div className="flex items-center gap-1 bg-[#131C30] border border-[#1C2942] rounded-xl p-1">
                  {(['all', 'bookmarks', 'notes'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setNotesFilter(f)}
                      className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                        notesFilter === f
                          ? 'bg-[#2563EB] text-white'
                          : 'text-[#8EA3C7] hover:text-white'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              {filteredSavedNotes.length === 0 ? (
                <div className="text-center py-10 text-xs text-[#8EA3C7] space-y-2">
                  <BookMarked className="w-8 h-8 text-[#64789C] mx-auto" />
                  <p>
                    No saved bookmarks or notes yet. Tap any verse while reading Scripture to highlight, bookmark, or write notes.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredSavedNotes.map((note) => (
                    <div
                      key={note.id}
                      className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[#F5C542]">
                            {note.reference}
                          </span>
                          {note.bookmarked && (
                            <Bookmark className="w-3.5 h-3.5 text-[#F5C542] fill-[#F5C542]" />
                          )}
                          {note.highlightColor && (
                            <span
                              className={`w-2.5 h-2.5 rounded-full ${
                                HIGHLIGHT_STYLES[note.highlightColor].swatchClass
                              }`}
                            />
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              openBibleReference(note.bookName, note.chapter)
                            }
                            className="text-xs font-semibold text-[#3B82F6] hover:underline cursor-pointer"
                          >
                            Open Chapter
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSavedNote(note)}
                            aria-label={`Delete note on ${note.reference}`}
                            className="w-7 h-7 rounded-lg text-[#8EA3C7] hover:text-rose-400 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-[#C7D4EA]">“{note.verseText}”</p>
                      {note.noteText && (
                        <div className="text-xs text-[#F4F6FB] bg-[#0B1220] border border-[#1C2942] rounded-lg px-3 py-2">
                          {note.noteText}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== 3. BIBLE TRIVIA ==================== */}
      {section === 'trivia' && (
        <div className="space-y-4">
          <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setTriviaMode('play')}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  triviaMode === 'play'
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#131C30] border border-[#1C2942] text-[#8EA3C7] hover:text-white'
                }`}
              >
                <HelpCircle className="w-4 h-4" />
                <span>Play Trivia ({combinedTriviaPool.length} Qs)</span>
              </button>
              <button
                type="button"
                onClick={() => setTriviaMode('leaderboard')}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  triviaMode === 'leaderboard'
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#131C30] border border-[#1C2942] text-[#8EA3C7] hover:text-white'
                }`}
              >
                <Trophy className="w-4 h-4 text-[#F5C542]" />
                <span>Leaderboard</span>
              </button>
              <button
                type="button"
                onClick={() => setTriviaMode('create')}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  triviaMode === 'create'
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#131C30] border border-[#1C2942] text-[#8EA3C7] hover:text-white'
                }`}
              >
                <Plus className="w-4 h-4" />
                <span>Add Question</span>
              </button>
            </div>

            <div className="flex items-center gap-3 font-mono-tabular text-xs">
              <span className="text-[#8EA3C7]">
                Score: <strong className="text-[#F4F6FB]">{quizScore}</strong>
              </span>
              <span className="text-[#F5C542] inline-flex items-center gap-1">
                <Flame className="w-3.5 h-3.5" />
                <span>Streak: {currentStreak}</span>
              </span>
            </div>
          </div>

          {triviaMode === 'play' && (
            <div className="space-y-4">
              {/* Category & Difficulty Controls */}
              <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <select
                    aria-label="Trivia category"
                    value={triviaCategory}
                    onChange={(e) => {
                      const nextCat = e.target.value as BibleTriviaCategory;
                      setTriviaCategory(nextCat);
                      startTriviaRound(nextCat, triviaDifficulty);
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs font-semibold text-[#F4F6FB] outline-none"
                  >
                    {TRIVIA_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        Category: {c}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Trivia difficulty"
                    value={triviaDifficulty}
                    onChange={(e) => {
                      const nextDiff = e.target.value as 'All' | BibleTriviaDifficulty;
                      setTriviaDifficulty(nextDiff);
                      startTriviaRound(triviaCategory, nextDiff);
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs font-semibold text-[#F4F6FB] outline-none"
                  >
                    {(['All', 'Easy', 'Medium', 'Hard'] as const).map((d) => (
                      <option key={d} value={d}>
                        Difficulty: {d}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => startTriviaRound()}
                  className="min-h-[38px] px-4 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-semibold text-[#F4F6FB] cursor-pointer"
                >
                  New 10-Question Round
                </button>
              </div>

              {/* Active Quiz Question or Finished Summary */}
              {quizFinished ? (
                <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-6 text-center space-y-4">
                  <Trophy className="w-10 h-10 text-[#F5C542] mx-auto" />
                  <div className="space-y-1">
                    <h3 className="font-display font-extrabold text-xl text-[#F4F6FB]">
                      Round Complete!
                    </h3>
                    <p className="text-xs text-[#8EA3C7]">
                      {triviaCategory} · {triviaDifficulty}
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-3 max-w-md mx-auto">
                    <div className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3">
                      <div className="text-[11px] text-[#8EA3C7]">Score</div>
                      <div className="font-mono-tabular font-bold text-lg text-[#F4F6FB]">
                        {quizScore}/{quizDeck.length}
                      </div>
                    </div>
                    <div className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3">
                      <div className="text-[11px] text-[#8EA3C7]">Accuracy</div>
                      <div className="font-mono-tabular font-bold text-lg text-emerald-400">
                        {Math.round((quizScore / Math.max(1, quizDeck.length)) * 100)}%
                      </div>
                    </div>
                    <div className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3">
                      <div className="text-[11px] text-[#8EA3C7]">Best Streak</div>
                      <div className="font-mono-tabular font-bold text-lg text-[#F5C542]">
                        {bestStreak}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => startTriviaRound()}
                      className="min-h-[40px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold cursor-pointer"
                    >
                      Play Again
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onShareVerseToFeed(
                          `Scored ${quizScore}/${quizDeck.length} (${Math.round(
                            (quizScore / Math.max(1, quizDeck.length)) * 100
                          )}%) with a ${bestStreak}x streak on VibeLife Bible Trivia (${triviaCategory})! #BibleTrivia #VibeLife`
                        ).then((ok) => {
                          if (ok) onNotify('Trivia score shared to VibeLife Feed!');
                        })
                      }
                      className="min-h-[40px] px-4 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[#F4F6FB] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5 text-[#00D2FF]" />
                      <span>Share Result</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTriviaMode('leaderboard')}
                      className="min-h-[40px] px-4 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#F5C542]/60 text-[#F5C542] text-xs font-semibold cursor-pointer"
                    >
                      View Leaderboard
                    </button>
                  </div>
                </div>
              ) : activeQuestion ? (
                <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono-tabular font-bold text-[#3B82F6]">
                      Question {quizIndex + 1} of {quizDeck.length}
                    </span>
                    <span className="text-[#8EA3C7]">
                      {activeQuestion.category} · {activeQuestion.difficulty}
                      {activeQuestion.authorName
                        ? ` · Submitted by ${activeQuestion.authorName}`
                        : ''}
                    </span>
                  </div>

                  <h3 className="font-display font-bold text-base sm:text-lg text-[#F4F6FB] leading-snug">
                    {activeQuestion.question}
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {activeQuestion.options.map((opt, idx) => {
                      const answered = selectedOption !== null;
                      const isCorrect = idx === activeQuestion.correctIndex;
                      const isPicked = idx === selectedOption;
                      const letter = String.fromCharCode(65 + idx);
                      let btnClass =
                        'bg-[#131C30] border-[#1C2942] text-[#F4F6FB] hover:border-[#3B82F6]';
                      if (answered) {
                        if (isCorrect) {
                          btnClass =
                            'bg-emerald-500/18 border-emerald-400 text-emerald-100';
                        } else if (isPicked) {
                          btnClass = 'bg-rose-500/18 border-rose-400 text-rose-100';
                        } else {
                          btnClass =
                            'bg-[#131C30]/60 border-[#1C2942] text-[#8EA3C7] opacity-75';
                        }
                      }

                      return (
                        <button
                          key={`${activeQuestion.id}_${idx}`}
                          type="button"
                          disabled={answered}
                          onClick={() => handleAnswerTrivia(idx)}
                          className={`min-h-[46px] px-4 py-2.5 rounded-xl border text-left text-xs font-medium flex items-center gap-3 transition-colors cursor-pointer disabled:cursor-default ${btnClass}`}
                        >
                          <span className="w-6 h-6 rounded-lg bg-[#0B1220] border border-[#2A3B5E] font-mono-tabular font-bold text-[11px] flex items-center justify-center shrink-0">
                            {letter}
                          </span>
                          <span className="flex-1">{opt}</span>
                        </button>
                      );
                    })}
                  </div>

                  {selectedOption !== null && (
                    <div className="bg-[#131C30] border border-[#1C2942] rounded-xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`text-xs font-bold ${
                            selectedOption === activeQuestion.correctIndex
                              ? 'text-emerald-400'
                              : 'text-rose-300'
                          }`}
                        >
                          {selectedOption === activeQuestion.correctIndex
                            ? 'Correct Answer!'
                            : typeof activeQuestion.correctIndex === 'number'
                              ? `Not quite — Answer: ${activeQuestion.options[activeQuestion.correctIndex]}`
                              : 'Answer recorded'}
                        </span>
                        <span className="font-mono-tabular text-xs font-semibold text-[#F5C542]">
                          {activeQuestion.reference}
                        </span>
                      </div>
                      {activeQuestion.explanation && (
                        <p className="text-xs text-[#C7D4EA] leading-relaxed">
                          {activeQuestion.explanation}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            openBibleReference(
                              activeQuestion.book,
                              activeQuestion.chapter
                            )
                          }
                          className="min-h-[38px] px-3.5 rounded-xl bg-[#0B1220] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-semibold text-[#3B82F6] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>Read {activeQuestion.book} {activeQuestion.chapter}</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleNextTriviaQuestion}
                          className="min-h-[38px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <span>
                            {quizIndex + 1 < quizDeck.length
                              ? 'Next Question'
                              : 'Finish Round'}
                          </span>
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          )}

          {triviaMode === 'leaderboard' && (
            <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-base text-[#F4F6FB]">
                    Bible Trivia Community Leaderboard
                  </h3>
                  <p className="text-xs text-[#8EA3C7]">
                    Top rounds completed across VibeLife members
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => startTriviaRound()}
                  className="min-h-[38px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold cursor-pointer"
                >
                  Play a Round
                </button>
              </div>

              {displayedLeaderboard.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#8EA3C7]">
                  Complete a Trivia round to post the first score on the board.
                </div>
              ) : (
                <div className="space-y-2">
                  {displayedLeaderboard.slice(0, 20).map((entry, idx) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 bg-[#131C30] border border-[#1C2942] rounded-xl px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono-tabular font-bold text-xs text-[#F5C542] w-6">
                          #{idx + 1}
                        </span>
                        <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#2563EB] to-[#00D2FF] text-white font-display font-bold text-xs flex items-center justify-center shrink-0">
                          {entry.userInitials}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#F4F6FB] truncate">
                            {entry.userName}
                          </div>
                          <div className="text-[11px] text-[#8EA3C7]">
                            {entry.category} · {entry.difficulty}
                          </div>
                        </div>
                      </div>
                      <div className="text-right font-mono-tabular shrink-0">
                        <div className="text-xs font-bold text-emerald-400">
                          {entry.score}/{entry.totalQuestions}
                        </div>
                        <div className="text-[11px] text-[#F5C542]">
                          {entry.streakBest}x streak
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {triviaMode === 'create' && (
            <form
              onSubmit={handleSubmitTriviaQuestion}
              className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-3.5"
            >
              <div>
                <h3 className="font-display font-bold text-base text-[#F4F6FB]">
                  Submit a Community Bible Trivia Question
                </h3>
                <p className="text-xs text-[#8EA3C7]">
                  Include exact Scripture proof so every player can verify and read the chapter.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={tqCategory}
                  onChange={(e) =>
                    setTqCategory(
                      e.target.value as Exclude<BibleTriviaCategory, 'All'>
                    )
                  }
                  className="min-h-[40px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                >
                  {TRIVIA_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={tqDifficulty}
                  onChange={(e) =>
                    setTqDifficulty(e.target.value as BibleTriviaDifficulty)
                  }
                  className="min-h-[40px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                >
                  {(['Easy', 'Medium', 'Hard'] as const).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <input
                type="text"
                value={tqQuestion}
                onChange={(e) => setTqQuestion(e.target.value)}
                placeholder="Write your Biblical question..."
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs text-[#F4F6FB] placeholder:text-[#64789C] outline-none"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={tqOptA}
                  onChange={(e) => setTqOptA(e.target.value)}
                  placeholder="Option A"
                  className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                />
                <input
                  type="text"
                  value={tqOptB}
                  onChange={(e) => setTqOptB(e.target.value)}
                  placeholder="Option B"
                  className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                />
                <input
                  type="text"
                  value={tqOptC}
                  onChange={(e) => setTqOptC(e.target.value)}
                  placeholder="Option C"
                  className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                />
                <input
                  type="text"
                  value={tqOptD}
                  onChange={(e) => setTqOptD(e.target.value)}
                  placeholder="Option D"
                  className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <select
                  value={tqCorrectIndex}
                  onChange={(e) => setTqCorrectIndex(Number(e.target.value))}
                  className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-emerald-300 font-semibold outline-none"
                >
                  <option value={0}>Correct: A</option>
                  <option value={1}>Correct: B</option>
                  <option value={2}>Correct: C</option>
                  <option value={3}>Correct: D</option>
                </select>
                <select
                  value={tqBook}
                  onChange={(e) => {
                    setTqBook(e.target.value);
                    setTqChapter(1);
                  }}
                  className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                >
                  {BIBLE_BOOKS.map((b) => (
                    <option key={b.id} value={b.name}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={150}
                  value={tqChapter}
                  onChange={(e) =>
                    setTqChapter(Math.max(1, Number(e.target.value) || 1))
                  }
                  placeholder="Chapter"
                  className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                />
                <input
                  type="text"
                  value={tqReference}
                  onChange={(e) => setTqReference(e.target.value)}
                  placeholder="Verse Ref (e.g. John 3:16)"
                  className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                />
              </div>

              <textarea
                rows={2}
                value={tqExplanation}
                onChange={(e) => setTqExplanation(e.target.value)}
                placeholder="Brief Biblical explanation..."
                className="w-full p-3 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs text-[#F4F6FB] placeholder:text-[#64789C] outline-none"
              />

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSubmittingTq}
                  className="min-h-[40px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {isSubmittingTq ? 'Submitting...' : 'Publish Trivia Question'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* ==================== 4. BIBLE STUDIES ==================== */}
      {section === 'studies' && (
        <div className="space-y-4">
          {/* Studies Sub-header */}
          <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setStudiesTab('courses')}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  studiesTab === 'courses'
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#131C30] border border-[#1C2942] text-[#8EA3C7] hover:text-white'
                }`}
              >
                <ListChecks className="w-4 h-4" />
                <span>Guided Courses ({BIBLE_STUDY_COURSES.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setStudiesTab('community')}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  studiesTab === 'community'
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#131C30] border border-[#1C2942] text-[#8EA3C7] hover:text-white'
                }`}
              >
                <MessageSquare className="w-4 h-4" />
                <span>Community Studies ({communityStudies.length})</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-mono-tabular text-[#8EA3C7]">
                {completedStudyStepsCount} completed
              </span>
              <button
                type="button"
                onClick={() => {
                  setStudiesTab('community');
                  setShowNewStudyForm((s) => !s);
                }}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-semibold text-[#F4F6FB] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4 text-[#00D2FF]" />
                <span>New Study Guide</span>
              </button>
            </div>
          </div>

          {studiesTab === 'courses' && (
            <div className="space-y-4">
              {/* Course Picker */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {BIBLE_STUDY_COURSES.map((course) => {
                  const active = course.id === activeCourse.id;
                  const completedLessons = course.lessons.filter((l) =>
                    isCompleted('study_lesson', l.id)
                  ).length;
                  return (
                    <button
                      key={course.id}
                      type="button"
                      onClick={() => {
                        setSelectedCourseId(course.id);
                        setSelectedLessonIndex(0);
                      }}
                      className={`text-left p-4 rounded-2xl border transition-colors cursor-pointer space-y-2 ${
                        active
                          ? 'bg-[#192642] border-[#3B82F6]'
                          : 'bg-[#0B1220] border-[#1C2942] hover:border-[#3B82F6]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-semibold">
                        <span className="text-[#F5C542]">{course.level}</span>
                        <span className="font-mono-tabular text-emerald-400">
                          {completedLessons}/{course.lessons.length} lessons
                        </span>
                      </div>
                      <h3 className="font-display font-bold text-sm text-[#F4F6FB]">
                        {course.title}
                      </h3>
                      <p className="text-xs text-[#8EA3C7]">{course.summary}</p>
                    </button>
                  );
                })}
              </div>

              {/* Lesson Tabs + Active Lesson Content */}
              <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-[#1C2942]">
                  {activeCourse.lessons.map((lesson, idx) => {
                    const done = isCompleted('study_lesson', lesson.id);
                    const active = idx === selectedLessonIndex;
                    return (
                      <button
                        key={lesson.id}
                        type="button"
                        onClick={() => setSelectedLessonIndex(idx)}
                        className={`min-h-[36px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          active
                            ? 'bg-[#2563EB] border-[#2563EB] text-white'
                            : 'bg-[#131C30] border-[#1C2942] text-[#C7D4EA] hover:border-[#3B82F6]'
                        }`}
                      >
                        {done && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />}
                        <span>
                          Lesson {lesson.lessonNumber}: {lesson.title}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {activeLesson && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-[#F5C542]">
                          {activeLesson.reference} · {activeCourse.category}
                        </div>
                        <h3 className="font-display font-extrabold text-xl text-[#F4F6FB]">
                          {activeLesson.title}
                        </h3>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            openBibleReference(activeLesson.book, activeLesson.chapter)
                          }
                          className="min-h-[38px] px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>Read {activeLesson.book} {activeLesson.chapter}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            toggleProgress(
                              'study_lesson',
                              activeLesson.id,
                              activeLesson.title
                            )
                          }
                          className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                            isCompleted('study_lesson', activeLesson.id)
                              ? 'bg-emerald-500/18 border-emerald-400 text-emerald-200'
                              : 'bg-[#131C30] border-[#1C2942] text-[#C7D4EA] hover:border-emerald-400/50'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {isCompleted('study_lesson', activeLesson.id)
                              ? 'Completed'
                              : 'Mark Complete'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <blockquote className="bg-[#131C30] border border-[#1C2942] rounded-xl p-4 text-sm text-[#F4F6FB] leading-relaxed">
                      “{activeLesson.keyVerseText}” —{' '}
                      <span className="font-semibold text-[#F5C542]">
                        {activeLesson.reference}
                      </span>
                    </blockquote>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="bg-[#131C30] border border-[#1C2942] rounded-xl p-4 space-y-2">
                        <div className="text-xs font-bold text-[#3B82F6] inline-flex items-center gap-1.5">
                          <Compass className="w-4 h-4" />
                          <span>Historical Context</span>
                        </div>
                        <p className="text-xs text-[#C7D4EA] leading-relaxed">
                          {activeLesson.historicalContext}
                        </p>
                      </div>

                      <div className="bg-[#131C30] border border-[#1C2942] rounded-xl p-4 space-y-2">
                        <div className="text-xs font-bold text-emerald-400 inline-flex items-center gap-1.5">
                          <Sparkles className="w-4 h-4" />
                          <span>Key Study Takeaways</span>
                        </div>
                        <ul className="space-y-1.5 text-xs text-[#C7D4EA]">
                          {activeLesson.takeaways.map((point) => (
                            <li key={point} className="flex items-start gap-2">
                              <span className="text-emerald-400 font-bold">•</span>
                              <span>{point}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="bg-[#131C30] border border-[#1C2942] rounded-xl p-4 space-y-2.5">
                      <div className="text-xs font-bold text-[#F5C542]">
                        Group Discussion Questions
                      </div>
                      <ol className="space-y-1.5 text-xs text-[#F4F6FB] list-decimal list-inside">
                        {activeLesson.discussionQuestions.map((q) => (
                          <li key={q}>{q}</li>
                        ))}
                      </ol>
                      <div className="pt-2 border-t border-[#1C2942] text-xs text-[#C7D4EA]">
                        <strong className="text-[#F4F6FB]">Prayer Focus:</strong>{' '}
                        {activeLesson.prayerFocus}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          onHostBibleStudyRoom(
                            `Bible Study: ${activeLesson.title} (${activeLesson.reference})`
                          )
                        }
                        className="min-h-[40px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#07111E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Video className="w-4 h-4" />
                        <span>Host Live Bible Study Room</span>
                      </button>
                      <button
                        type="button"
                        onClick={handlePublishLessonAsCommunityStudy}
                        className="min-h-[40px] px-4 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[#F4F6FB] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageSquare className="w-4 h-4 text-[#00D2FF]" />
                        <span>Open Group Discussion Thread</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {studiesTab === 'community' && (
            <div className="space-y-4">
              {showNewStudyForm && (
                <form
                  onSubmit={handleCreateCommunityStudy}
                  className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-display font-bold text-base text-[#F4F6FB]">
                      Create a Community Bible Study Guide
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowNewStudyForm(false)}
                      className="text-xs text-[#8EA3C7] hover:text-white cursor-pointer"
                    >
                      Close
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={newStudyTitle}
                      onChange={(e) => setNewStudyTitle(e.target.value)}
                      placeholder="Study title (e.g. Walking Through Psalm 23)"
                      className="min-h-[40px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                    />
                    <input
                      type="text"
                      value={newStudyCategory}
                      onChange={(e) => setNewStudyCategory(e.target.value)}
                      placeholder="Category (e.g. Faith, Gospels, Youth)"
                      className="min-h-[40px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <select
                      value={newStudyBook}
                      onChange={(e) => {
                        setNewStudyBook(e.target.value);
                        setNewStudyChapter(1);
                      }}
                      className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                    >
                      {BIBLE_BOOKS.map((b) => (
                        <option key={b.id} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={150}
                      value={newStudyChapter}
                      onChange={(e) =>
                        setNewStudyChapter(Math.max(1, Number(e.target.value) || 1))
                      }
                      className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                    />
                    <input
                      type="text"
                      value={newStudyRef}
                      onChange={(e) => setNewStudyRef(e.target.value)}
                      placeholder="Reference (e.g. Psalms 23:1-6)"
                      className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                    />
                  </div>

                  <textarea
                    rows={3}
                    value={newStudySummary}
                    onChange={(e) => setNewStudySummary(e.target.value)}
                    placeholder="Study introduction and key biblical theme..."
                    className="w-full p-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                  />

                  <textarea
                    rows={3}
                    value={newStudyQuestionsText}
                    onChange={(e) => setNewStudyQuestionsText(e.target.value)}
                    placeholder="Discussion questions (one per line)..."
                    className="w-full p-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                  />

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isCreatingStudy}
                      className="min-h-[40px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>
                        {isCreatingStudy ? 'Publishing...' : 'Publish Study Guide'}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              {communityStudies.length === 0 ? (
                <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-8 text-center space-y-3">
                  <Users className="w-9 h-9 text-[#3B82F6] mx-auto" />
                  <div className="space-y-1">
                    <h3 className="font-display font-bold text-base text-[#F4F6FB]">
                      Start the First Community Bible Study Thread
                    </h3>
                    <p className="text-xs text-[#8EA3C7] max-w-md mx-auto">
                      Create a shared Bible study guide or open a discussion thread from any Guided Course lesson so members can share reflections and pray together.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNewStudyForm(true)}
                    className="min-h-[40px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold cursor-pointer"
                  >
                    Create Community Study
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                  <div className="md:col-span-5 space-y-2.5">
                    {communityStudies.map((study) => {
                      const active = activeCommunityStudy?.id === study.id;
                      return (
                        <button
                          key={study.id}
                          type="button"
                          onClick={() => setActiveCommunityStudyId(study.id)}
                          className={`w-full text-left p-3.5 rounded-2xl border transition-colors cursor-pointer space-y-1.5 ${
                            active
                              ? 'bg-[#192642] border-[#3B82F6]'
                              : 'bg-[#0B1220] border-[#1C2942] hover:border-[#3B82F6]/60'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-[#F5C542]">
                              {study.passageRef}
                            </span>
                            <span className="text-[#8EA3C7]">{study.category}</span>
                          </div>
                          <div className="font-display font-bold text-sm text-[#F4F6FB]">
                            {study.title}
                          </div>
                          <div className="text-[11px] text-[#8EA3C7]">
                            By {study.authorName}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {activeCommunityStudy && (
                    <div className="md:col-span-7 bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#1C2942]">
                        <div>
                          <div className="text-[11px] font-semibold text-[#F5C542]">
                            {activeCommunityStudy.passageRef} ·{' '}
                            {activeCommunityStudy.category}
                          </div>
                          <h3 className="font-display font-extrabold text-lg text-[#F4F6FB]">
                            {activeCommunityStudy.title}
                          </h3>
                          <div className="text-[11px] text-[#8EA3C7]">
                            Led by {activeCommunityStudy.authorName}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              openBibleReference(
                                activeCommunityStudy.book,
                                activeCommunityStudy.chapter
                              )
                            }
                            className="min-h-[36px] px-3 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold cursor-pointer"
                          >
                            Read Passage
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onHostBibleStudyRoom(
                                `Bible Study: ${activeCommunityStudy.title}`
                              )
                            }
                            className="min-h-[36px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#07111E] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Video className="w-3.5 h-3.5" />
                            <span>Study Room</span>
                          </button>
                          {(user?.uid === activeCommunityStudy.authorId || isAdmin) && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!isVerifiedUser) {
                                  onNotify('Please verify your email address before deleting a study.');
                                  return;
                                }
                                void deleteCommunityBibleStudy(activeCommunityStudy.id);
                              }}
                              aria-label="Delete study"
                              className="w-9 h-9 rounded-xl bg-[#131C30] border border-[#1C2942] text-[#8EA3C7] hover:text-rose-400 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="text-xs text-[#C7D4EA] leading-relaxed">
                        {activeCommunityStudy.summary}
                      </p>

                      <div className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3.5 space-y-1.5">
                        <div className="text-xs font-bold text-[#F5C542]">
                          Discussion Questions
                        </div>
                        <ol className="space-y-1 text-xs text-[#F4F6FB] list-decimal list-inside">
                          {activeCommunityStudy.questions.map((q) => (
                            <li key={q}>{q}</li>
                          ))}
                        </ol>
                      </div>

                      {/* Real-time Study Discussions */}
                      <div className="space-y-3 pt-2 border-t border-[#1C2942]">
                        <div className="text-xs font-bold text-[#F4F6FB]">
                          Group Reflections &amp; Prayer ({studyDiscussions.length})
                        </div>

                        <div className="space-y-2 max-h-60 overflow-y-auto">
                          {studyDiscussions.length === 0 ? (
                            <div className="text-xs text-[#64789C] py-2">
                              Share your reflection or prayer request below.
                            </div>
                          ) : (
                            studyDiscussions.map((c) => (
                              <div
                                key={c.id}
                                className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3 flex items-start gap-2.5"
                              >
                                <div className="w-7 h-7 rounded-full bg-[#2563EB] text-white font-display font-bold text-[10px] flex items-center justify-center shrink-0">
                                  {c.authorInitials}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-semibold text-[#F4F6FB]">
                                    {c.authorName}
                                  </div>
                                  <p className="text-xs text-[#C7D4EA] mt-0.5 leading-relaxed">
                                    {c.text}
                                  </p>
                                </div>
                              </div>
                            ))
                          )}
                        </div>

                        <form onSubmit={handlePostDiscussion} className="flex gap-2">
                          <input
                            type="text"
                            value={discussionDraft}
                            onChange={(e) => setDiscussionDraft(e.target.value)}
                            placeholder="Share a reflection or prayer note..."
                            className="flex-1 min-h-[40px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs text-[#F4F6FB] placeholder:text-[#64789C] outline-none"
                          />
                          <button
                            type="submit"
                            disabled={isPostingDiscussion}
                            className="min-h-[40px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Post</span>
                          </button>
                        </form>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== 5. HOMECELL FELLOWSHIP ==================== */}
      {section === 'homecell' && (
        <HomecellHubView
          user={user}
          authMember={authMember}
          isAdmin={isAdmin}
          allProfiles={allProfiles}
          leakProtectionEnabled={leakProtectionEnabled}
          isDataSaverActive={isDataSaverActive}
          getAuthToken={getAuthToken}
          focusHomecell={focusHomecell}
          onShareVerseToFeed={onShareVerseToFeed}
          onRequireAuth={onRequireAuth}
          onNotify={onNotify}
          onReportLeak={onReportLeak}
        />
      )}
    </div>
  );
};
