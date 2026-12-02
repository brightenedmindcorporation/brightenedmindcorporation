export interface LessonSection {
  heading: string;
  body: string[];
}

export interface Lesson {
  id: number;
  title: string;
  subtitle: string;
  sections: LessonSection[];
  /** Full text passed to the browser's speechSynthesis for "Listen Lesson". */
  speakText: string;
  videoTopic: string;
  /** Optional YouTube/Vimeo URL embedded in the lesson's Video card. Falls back to videoTopic text when absent. */
  videoUrl?: string;
  /** Id of a hand-drawn diagram (office course), shown under the lesson text. */
  figure?: string;
  readingTitle: string;
  reading: string[];
  readingSpeakText: string;
  exercises: string[];
  speakingTopic: string;
  /** Practice sentences for the writing lab. Added by the server when it sends the lesson to a student. */
  exerciseSentences?: string[];
  /** True when the lesson is not open for this student yet: the server then sends only its title, nothing else. */
  locked?: boolean;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  answer: string;
}

export interface Quiz {
  lessonId: number;
  title: string;
  subtitle: string;
  questions: QuizQuestion[];
  passingScore: number;
  /** True when the quiz is not open yet: no questions are sent. */
  locked?: boolean;
}

export interface FinalQuiz {
  title: string;
  subtitle: string;
  questions: QuizQuestion[];
  passingScore: number;
  locked?: boolean;
}

export interface LevelCurriculum {
  langCode: string;
  langLabel: string;
  langSlug: string;
  level: number;
  levelTitle: string;
  levelSubtitle: string;
  lessons: Lesson[];
  quizzes: Quiz[];
  finalQuiz: FinalQuiz;
}
