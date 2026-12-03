import { FileCode, FileJson, FileText } from 'lucide-react';
import { ToolLogo } from '@/components/verre/ui/chips';
import { documentExtension, TEXT_EXTENSIONS } from '@/lib/documents';
import { cn } from '@/lib/verre/cn';

// Le logo du format, d'après l'extension du titre (le nom du fichier envoyé) ; les autres formats gardent l'icône.
const LOGOS: Record<string, string> = {
  pdf: 'pdf',
  docx: 'word',
  rtf: 'word',
  xlsx: 'excel',
  csv: 'excel',
  pptx: 'powerpoint',
  odt: 'writer',
  ods: 'calc',
};
const logoOf = (title: string | null) => LOGOS[documentExtension(title ?? '')];

// Sans logo : du texte (et Markdown), du JSON, ou du code et de la configuration (le reste de TEXT_EXTENSIONS).
const PROSE: ReadonlySet<string> = new Set(['txt', 'md', 'mdx', 'rst', 'adoc', 'log']);
const CODE: ReadonlySet<string> = new Set<string>(TEXT_EXTENSIONS);
const iconOf = (title: string | null) => {
  const ext = documentExtension(title ?? '');
  if (ext === 'json' || ext === 'jsonc') return FileJson;
  return CODE.has(ext) && !PROSE.has(ext) ? FileCode : FileText;
};

/** La marque d'un fichier : le logo de son format, ou l'icône d'un texte, d'un JSON, d'un code. */
export function FileMark({ title, size }: { title: string | null; size: number }) {
  const logo = logoOf(title);
  if (logo) return <ToolLogo kind={logo} size={size} />;
  const Icon = iconOf(title);
  return (
    <Icon
      aria-hidden="true"
      className="shrink-0 text-muted"
      strokeWidth={1.6}
      style={{ width: size, height: size }}
    />
  );
}

export const FolderIcon = ({ className }: { className?: string }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className={cn('size-[18px] shrink-0 text-f4', className)}
    fill="currentColor"
  >
    <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2h8.4A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" />
  </svg>
);

/** Trois fichiers en éventail (Word, PDF, Excel) ; un fichier tenu au-dessus de la page les écarte. */
export function FanOfFiles({ spread }: { spread: boolean }) {
  return (
    <div aria-hidden="true" className="relative h-16 w-36">
      {(['word', 'pdf', 'excel'] as const).map((t, i) => (
        <span
          key={t}
          className="absolute top-1/2 left-1/2 flex size-14 items-center justify-center rounded-2xl border border-line bg-sheet shadow-[0_8px_20px_-12px_rgba(15,15,13,0.35)] transition-transform duration-500 ease-[cubic-bezier(.16,1,.3,1)]"
          style={{
            transform: `translate(-50%,-50%) translateX(${(i - 1) * (spread ? 46 : 30)}px) rotate(${(i - 1) * (spread ? 14 : 8)}deg)`,
            zIndex: i === 1 ? 2 : 1,
          }}
        >
          <ToolLogo kind={t} size={28} />
        </span>
      ))}
    </div>
  );
}
