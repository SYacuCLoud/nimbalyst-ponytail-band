import { useEffect, useRef, useState } from 'react';

// shortcut: 님블 내부 DOM(textarea.ai-chat-input-field)에 기대요. 님블이 바뀌어 못 찾으면 클립보드 복사와 패널 전체 너비로 돌아가요.
const chatInput = () => [...document.querySelectorAll<HTMLTextAreaElement>('textarea.ai-chat-input-field')].find(t => t.offsetParent);

// host.exec 셸이 역슬래시와 $ 를 해석해서, 둘 다 쓰지 않아요.
const ps = (body: string) => `powershell -NoProfile -Command "${body}"`;
const HOME = `([Environment]::GetFolderPath('UserProfile'))`;
const CSV = `(Join-Path ${HOME} '.config/ponytail/band/C___PLM.csv')`;
// CSV 의 key 는 "<Claude 세션 id 앞 8글자>-<시각>" 이에요. 그 세션의 마지막 줄을 읽고, 세션을 모르면 파일의 마지막 줄을 읽어요.
const csvCmd = (claude?: string) => /^[0-9a-f]{8}$/.test(claude ?? '')
  ? ps(`Get-Content -Path ${CSV} | Select-String -Pattern '^${claude}-' | Select-Object -Last 1 | ForEach-Object Line`)
  : ps(`Get-Content -Tail 1 -Path ${CSV}`);
// 화면에 보이는 채팅의 님블 세션 id 예요.
const visibleSession = () => chatInput()?.closest('[data-session-id]')?.getAttribute('data-session-id') ?? '';
const LEVEL_CMD = ps(`Get-Content -Path (Join-Path ${HOME} '.claude/.ponytail-active')`);
const BOARD_CMD = ps(`Start-Process (Join-Path ${HOME} '.config/ponytail/band/board.html')`);
const COLS = ['key','started','project','name','cost_usd','turns','agent_minutes','tokens_total','tokens_output','reuse_pct','reused','new','callers_open','tests','level','model'];

export function splitCsv(line: string): string[] {
  return [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map(m => m[1].replace(/^"|"$/g, '').replace(/""/g, '"')).slice(0, -1);
}

const elapsed = (min: number) => min < 1 ? `${Math.round(min * 60)}s` : min < 60 ? `${Math.round(min)}m` : `${Math.floor(min / 60)}h${Math.round(min % 60)}m`;
const tok = (n: number) => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${(n / 1e3).toFixed(1)}k`;

const card = { boxSizing: 'border-box', margin: 6, padding: '8px 14px', borderRadius: 10, background: 'var(--nim-bg-tertiary)', color: 'var(--nim-text)', font: '14px system-ui' } as const;
const row1 = { display: 'flex', alignItems: 'center', gap: 6 } as const;
const btn = { background: 'none', border: 0, padding: '4px 10px', borderRadius: 8, color: 'var(--nim-text)', font: 'inherit', cursor: 'pointer' } as const;
const muted = { color: 'var(--nim-text-muted)' } as const;

// Claude 밴드의 세 칸처럼 작은 이름, 큰 값, 작은 설명을 세로로 쌓아요.
const Stat = ({ label, value, sub, first }: { label: string; value: string; sub: string; first?: boolean }) => (
  <div style={{ flex: 1, minWidth: 0, padding: '0 14px', ...(first ? { paddingLeft: 0 } : { borderLeft: '1px solid var(--nim-border)' }) }}>
    <div style={{ ...muted, fontSize: 13 }}>{label}</div>
    <div style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.4 }}>{value}</div>
    <div style={{ ...muted, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</div>
  </div>
);

function BandPanel({ host }: { host: any }) {
  const [row, setRow] = useState<Record<string, string> | null>(null);
  const [level, setLevel] = useState('off');
  const [details, setDetails] = useState(false);
  const [note, setNote] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ marginLeft: number; width: number } | null>(null);
  // 밴드를 보이는 채팅 입력칸과 같은 왼쪽 끝과 너비로 맞춰요.
  const fit = () => {
    const c = chatInput()?.closest('.ai-chat-input')?.getBoundingClientRect(), p = root.current?.getBoundingClientRect();
    setBox(c && p ? { marginLeft: Math.max(0, c.left - p.left), width: c.width } : null);
  };
  useEffect(() => { fit(); addEventListener('resize', fit); const t = setInterval(fit, 1000); return () => { removeEventListener('resize', fit); clearInterval(t); }; }, []);
  useEffect(() => {
    let shown = '', at = 0;
    const load = async (session: string) => {
      const q = session ? await host.data.query('SELECT provider_session_id FROM ai_sessions WHERE id = $1', [session]).catch(() => []) : [];
      const claude = String(q[0]?.provider_session_id ?? '').slice(0, 8);
      const [r, l] = await Promise.all([host.exec(csvCmd(claude), { timeout: 5000 }), host.exec(LEVEL_CMD, { timeout: 5000 })]);
      const line = r?.success ? String(r.stdout).trim() : '';
      if (line) { const v = splitCsv(line); setRow(Object.fromEntries(COLS.map((c, i) => [c, v[i] ?? '']))); setNote(''); }
      else { setRow(null); setNote(r?.success ? '이 세션은 아직 기록이 없어요' : r?.stderr || 'CSV 를 읽지 못했어요'); }
      setLevel(l?.success ? String(l.stdout).trim() || 'off' : 'off');
    };
    // 1초마다 보이는 세션을 확인해서, 바뀌면 바로 읽고 같으면 5초마다 다시 읽어요.
    const tick = () => { const s = visibleSession(); if (s !== shown || Date.now() - at > 5000) { shown = s; at = Date.now(); load(s); } };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [host]);
  // 님블 확장 API 에는 채팅 입력 기능이 없어서, 보이는 채팅 입력칸 맨 앞에 직접 넣어요. 못 찾으면 클립보드에 복사해요.
  const inserted = useRef('');
  const insert = async (cmd: string) => {
    const ta = chatInput();
    if (ta) {
      // 바로 전에 버튼이 넣은 명령이 맨 앞에 그대로 있을 때만 그 명령을 바꿔요. 사용자가 쓴 글은 건드리지 않아요.
      const rest = inserted.current && ta.value.startsWith(inserted.current) ? ta.value.slice(inserted.current.length) : ta.value;
      inserted.current = rest ? `${cmd} ` : cmd;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta, inserted.current + rest);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus();
      ta.setSelectionRange(cmd.length, cmd.length);
      setNote('입력칸 맨 앞에 넣었어요');
    } else { await navigator.clipboard.writeText(cmd); setNote(`${cmd} 를 복사했어요`); }
    setTimeout(() => setNote(''), 3000);
  };
  const r = row ?? {} as Record<string, string>;
  return (
    <div ref={root}>
      <div style={{ ...card, ...box }}>
        <div style={row1}>
          {details
            // 원래 밴드처럼 레벨을 누르면 네 레벨이 펼쳐지고, 고르면 /ponytail:ponytail <레벨> 을 입력칸에 넣어요.
            ? ['off', 'lite', 'full', 'ultra'].map(lv => (
              <button key={lv} style={{ ...btn, ...(lv === level ? { background: 'var(--nim-text)', color: 'var(--nim-bg)' } : muted) }}
                onClick={() => insert(`/ponytail:ponytail ${lv}`)}>{lv}</button>))
            : <>
                <button style={btn} onClick={() => setDetails(true)} title="레벨 바꾸기">
                  <span style={{ color: level === 'off' ? 'var(--nim-text-disabled)' : 'var(--nim-primary)' }}>●</span> {level}
                </button>
                <span style={{ padding: '0 6px' }}>${Number(r.cost_usd || 0).toFixed(2)}</span>
                <span style={muted}>{tok(Number(r.tokens_total || 0))} tok</span>
                <span style={muted}>{elapsed(Number(r.agent_minutes || 0))}</span>
              </>}
          <span style={{ ...muted, flex: 1, textAlign: 'right', fontSize: 12, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{note}</span>
          <button style={btn} onClick={() => insert('/ponytail:ponytail-review')}>Review</button>
          <button style={btn} onClick={() => insert('/ponytail:ponytail-audit')}>Audit</button>
          <button style={btn} onClick={() => host.exec(BOARD_CMD)}>Board</button>
          <button style={btn} onClick={() => setDetails(!details)}>{details ? 'Compact' : 'Details'}</button>
        </div>
        {details && row && (
          <>
            <div style={{ display: 'flex', borderTop: '1px solid var(--nim-border)', marginTop: 6, paddingTop: 8 }}>
              <Stat first label="cost" value={`$${Number(r.cost_usd).toFixed(2)}`} sub={Number(r.turns) || 0 ? `⌀ $${(Number(r.cost_usd) / Number(r.turns) || 0).toFixed(2)} / turn` : ''} />
              <Stat label="tokens" value={tok(Number(r.tokens_total))} sub={`${r.turns} turns · ${tok(Number(r.tokens_output))} out`} />
              <Stat label="agent time" value={elapsed(Number(r.agent_minutes))} sub={Number(r.turns) || 0 ? `⌀ ${elapsed(Number(r.agent_minutes) / Number(r.turns) || 0)} / turn` : ''} />
            </div>
            <div style={{ ...muted, fontSize: 12, marginTop: 6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={r.name}>
              {r.model} · tests {r.tests} · callers open {r.callers_open || 0} · {r.name}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export const panels = { band: { component: BandPanel } };
export const components = { BandPanel };
export function activate() {}
export function deactivate() {}
