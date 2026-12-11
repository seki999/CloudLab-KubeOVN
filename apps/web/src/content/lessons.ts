/**
 * Lesson loader. Lessons live in labs/NN-slug/README.md (Markdown + YAML front matter)
 * so they are readable on GitHub and bundled into the web app at build time.
 */
import { load as loadYaml } from 'js-yaml';

export interface GlossaryTerm {
  zh: string;
  en: string;
  ja: string;
  desc?: string;
}

export interface QuizQuestion {
  q: string;
  options: string[];
  answer: number;
  explain: string;
}

export interface LessonMeta {
  id: number;
  slug: string;
  stage: number;
  title: string;
  titleEn: string;
  titleJa: string;
  minutes: number;
  osi: number[];
  objectives: string[];
  prerequisites: string[];
  glossary: GlossaryTerm[];
  quiz: QuizQuestion[];
  references: { title: string; url: string }[];
  browserLab?: string;
  diagram?: string;
  liveLab?: boolean;
}

export interface Lesson extends LessonMeta {
  dir: string;
  sections: { title: string; body: string }[];
}

export const REQUIRED_SECTIONS = [
  '技术原理',
  '实际使用场景',
  '环境准备',
  '操作命令',
  '配置文件',
  '命令解释',
  '预期执行结果',
  '自动化验证',
  '常见错误',
  '故障排查',
  '课后练习',
  '实验清理',
] as const;

export const STAGES: { n: number; title: string; titleEn: string; titleJa: string }[] = [
  { n: 1, title: '基础环境', titleEn: 'Foundations', titleJa: '基盤環境' },
  { n: 2, title: '云网络基础', titleEn: 'Cloud networking basics', titleJa: 'クラウドネットワーク基礎' },
  { n: 3, title: '云网络进阶', titleEn: 'Advanced cloud networking', titleJa: 'クラウドネットワーク応用' },
  { n: 4, title: '跨云网络', titleEn: 'Cross-cloud networking', titleJa: 'クロスクラウドネットワーク' },
  { n: 5, title: '云计算应用', titleEn: 'Cloud applications', titleJa: 'クラウドアプリケーション' },
  { n: 6, title: '综合实战', titleEn: 'Capstone practice', titleJa: '総合演習' },
];

export function parseLesson(dir: string, raw: string): Lesson {
  const text = raw.replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!m) throw new Error(`${dir}: missing YAML front matter`);
  const meta = loadYaml(m[1]) as LessonMeta;
  const body = m[2];
  const sections: { title: string; body: string }[] = [];
  const re = /^## (.+)$/gm;
  const heads: { title: string; start: number; end: number }[] = [];
  let h: RegExpExecArray | null;
  while ((h = re.exec(body))) heads.push({ title: h[1].trim(), start: h.index, end: re.lastIndex });
  heads.forEach((hd, i) => {
    const next = heads[i + 1]?.start ?? body.length;
    sections.push({ title: hd.title, body: body.slice(hd.end, next).trim() });
  });
  return {
    ...meta,
    objectives: meta.objectives ?? [],
    prerequisites: meta.prerequisites ?? [],
    glossary: meta.glossary ?? [],
    quiz: meta.quiz ?? [],
    references: meta.references ?? [],
    osi: meta.osi ?? [],
    dir,
    sections,
  };
}

const files = import.meta.glob('../../../../labs/*/README.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export const LESSONS: Lesson[] = Object.entries(files)
  .map(([path, raw]) => parseLesson(path.split('/').slice(-2, -1)[0], raw))
  .sort((a, b) => a.id - b.id);

export function getLesson(id: number): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}

export function lessonTitle(l: LessonMeta, locale: string): string {
  return locale === 'en' ? l.titleEn : locale === 'ja' ? l.titleJa : l.title;
}
