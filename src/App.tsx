import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import Preview from "./components/Preview";
import {
  DEFAULTS,
  arrange,
  buildModel,
  geometryToSTL,
  loadFonts,
  qrPayload,
} from "./lib/cardGeometry";
import type { Fonts, Params } from "./lib/cardGeometry";

const STORAGE_KEY = "parking-card-params-v1";

/* ------------------------------ UI-кирпичи ------------------------------ */
function Section({ title, icon, children, open = true }: { title: string; icon: string; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group rounded-2xl border border-white/10 bg-slate-900/70 backdrop-blur">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 select-none">
        <span className="text-xl">{icon}</span>
        <span className="flex-1 text-base font-semibold text-slate-100">{title}</span>
        <span className="text-slate-400 transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="space-y-3.5 border-t border-white/5 px-4 pb-4 pt-3.5">{children}</div>
    </details>
  );
}

function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-1.5">
      <div className="text-sm font-medium text-slate-300">{children}</div>
      {hint && <div className="text-xs leading-snug text-slate-500">{hint}</div>}
    </div>
  );
}

const inputCls =
  "w-full rounded-xl border border-white/10 bg-slate-950/80 px-3.5 py-2.5 text-base text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-amber-400/70 focus:ring-2 focus:ring-amber-400/20";

function TextField({ label, value, onChange, hint, placeholder }: { label: string; value: string; onChange: (v: string) => void; hint?: string; placeholder?: string }) {
  return (
    <label className="block">
      <Label hint={hint}>{label}</Label>
      <input className={inputCls} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function NumField({ label, value, onChange, step = 1, min, max, unit = "мм", hint }: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; unit?: string; hint?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    if (parseFloat(text.replace(",", ".")) !== value) setText(String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const commit = (t: string) => {
    setText(t);
    const v = parseFloat(t.replace(",", "."));
    if (!Number.isNaN(v)) onChange(v);
  };
  const bump = (d: number) => {
    let v = Math.round((value + d * step) * 1000) / 1000;
    if (min !== undefined) v = Math.max(min, v);
    if (max !== undefined) v = Math.min(max, v);
    onChange(v);
  };
  return (
    <div>
      <Label hint={hint}>{label}</Label>
      <div className="flex items-stretch overflow-hidden rounded-xl border border-white/10 bg-slate-950/80 focus-within:border-amber-400/70 focus-within:ring-2 focus-within:ring-amber-400/20">
        <button type="button" onClick={() => bump(-1)} className="w-11 shrink-0 text-xl text-slate-300 active:bg-white/10">−</button>
        <input
          inputMode="decimal"
          value={text}
          onChange={(e) => commit(e.target.value)}
          onBlur={() => setText(String(value))}
          className="min-w-0 flex-1 bg-transparent px-1 py-2.5 text-center text-base text-slate-100 outline-none"
        />
        <span className="flex items-center pr-1 text-xs text-slate-500">{unit}</span>
        <button type="button" onClick={() => bump(1)} className="w-11 shrink-0 text-xl text-slate-300 active:bg-white/10">+</button>
      </div>
    </div>
  );
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { v: T; label: string }[] }) {
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-slate-950/80 p-1">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          onClick={() => onChange(o.v)}
          className={`rounded-lg px-2 py-2 text-sm font-medium transition ${
            value === o.v ? "bg-amber-400 text-slate-900 shadow" : "text-slate-300 active:bg-white/10"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <button type="button" onClick={() => onChange(!value)} className="flex w-full items-center gap-3 text-left">
      <div className="flex-1">
        <div className="text-sm font-medium text-slate-200">{label}</div>
        {hint && <div className="text-xs leading-snug text-slate-500">{hint}</div>}
      </div>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition ${value ? "bg-amber-400" : "bg-slate-700"}`}>
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${value ? "left-[22px]" : "left-0.5"}`} />
      </span>
    </button>
  );
}

/* ------------------------------ сохранение файлов ------------------------------ */
interface CapacitorLike {
  Capacitor?: { isNativePlatform?: () => boolean; Plugins?: Record<string, any> };
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function saveFile(name: string, buf: ArrayBuffer) {
  const cap = (window as unknown as CapacitorLike).Capacitor;
  const fs = cap?.Plugins?.Filesystem;
  const share = cap?.Plugins?.Share;
  if (cap?.isNativePlatform?.() && fs && share) {
    const res = await fs.writeFile({ path: name, data: toBase64(buf), directory: "CACHE" });
    await share.share({ title: name, url: res.uri, dialogTitle: "Сохранить / отправить STL" });
    return;
  }
  const blob = new Blob([buf], { type: "model/stl" });
  const file = new File([blob], name, { type: "model/stl" });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  const isTouch = matchMedia("(pointer: coarse)").matches;
  if (isTouch && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: name });
      return;
    } catch {
      /* пользователь закрыл меню — пробуем обычное скачивание */
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* ---------------------------------- App ---------------------------------- */
export default function App() {
  const [params, setParams] = useState<Params>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
    } catch { /* ignore */ }
    return DEFAULTS;
  });
  const [layout, setLayout] = useState<"print" | "assembled">("assembled");
  const [fonts, setFonts] = useState<Fonts | null>(null);
  const [fontErr, setFontErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadFonts().then(setFonts).catch((e) => setFontErr(String(e)));
  }, []);
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(params)); } catch { /* ignore */ }
  }, [params]);

  const set = <K extends keyof Params>(k: K, v: Params[K]) => setParams((p) => ({ ...p, [k]: v }));
  const deferred = useDeferredValue(params);
  const pending = deferred !== params;

  const result = useMemo(() => {
    if (!fonts) return null;
    try {
      return { model: buildModel(deferred, fonts), error: "" };
    } catch (e) {
      console.error(e);
      return { model: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [deferred, fonts]);

  const model = result?.model ?? null;
  const previewParts = useMemo(() => (model ? arrange(model, deferred, layout) : []), [model, deferred, layout]);
  const fitKey = layout + (deferred.stand ? "s" : "n") + deferred.cardW + deferred.cardH + deferred.legPrint;

  const exportParts = () => (model ? arrange(model, deferred, "print") : []);
  const downloadOne = async (id: string) => {
    const part = exportParts().find((p) => p.id === id);
    if (part) await saveFile(part.file, geometryToSTL(part.geo));
  };
  const downloadAll = async () => {
    setBusy(true);
    try {
      for (const part of exportParts()) {
        await saveFile(part.file, geometryToSTL(part.geo));
        await new Promise((r) => setTimeout(r, 600));
      }
    } finally {
      setBusy(false);
    }
  };

  const payload = qrPayload(params);
  const exportList = model ? arrange(model, deferred, "print") : [];

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-950 to-slate-900 text-slate-100">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-slate-950/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400 text-xl font-black text-slate-900">P</div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold leading-tight">Парковочные карточки</h1>
            <p className="truncate text-xs text-slate-400">Конструктор 3D-модели · QR · ножка · STL для печати</p>
          </div>
          <button
            onClick={() => { if (confirm("Сбросить все параметры к исходным?")) setParams(DEFAULTS); }}
            className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 active:bg-white/10"
          >
            Сброс
          </button>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-4 px-3 py-4 lg:grid-cols-[1.1fr_1fr] lg:px-4">
        {/* ----------- Превью ----------- */}
        <div className="lg:sticky lg:top-[72px] lg:self-start">
          <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-slate-800 to-slate-950">
            <div className="h-[44vh] min-h-[300px] lg:h-[calc(100vh-250px)]">
              <Preview parts={previewParts} fitKey={fitKey} />
            </div>
            {(!fonts || pending) && (
              <div className="absolute right-3 top-3 rounded-full bg-black/60 px-3 py-1 text-xs text-amber-300">
                {fonts ? "Пересчёт…" : fontErr ? "Ошибка шрифта" : "Загрузка шрифта…"}
              </div>
            )}
            <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-black/50 p-1 backdrop-blur">
                {([["assembled", "Собрано"], ["print", "Для печати"]] as const).map(([v, l]) => (
                  <button
                    key={v}
                    onClick={() => setLayout(v)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium ${layout === v ? "bg-amber-400 text-slate-900" : "text-slate-200"}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <div className="rounded-lg bg-black/50 px-2.5 py-1.5 text-[11px] text-slate-300 backdrop-blur">
                {params.cardW}×{params.cardH}×{params.baseT} мм
              </div>
            </div>
          </div>

          {(result?.error || model?.errors.length || model?.warnings.length) ? (
            <div className="mt-3 space-y-2">
              {result?.error && <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">{result.error}</div>}
              {model?.errors.map((e) => (
                <div key={e} className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">{e}</div>
              ))}
              {model?.warnings.map((e) => (
                <div key={e} className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">{e}</div>
              ))}
            </div>
          ) : null}

          {/* Экспорт */}
          <div className="mt-3 rounded-2xl border border-white/10 bg-slate-900/70 p-4">
            <div className="mb-3 flex items-center gap-2">
              <span className="text-xl">📦</span>
              <h2 className="text-base font-semibold">Файлы для 3D-печати (STL)</h2>
            </div>
            <button
              disabled={!model || busy}
              onClick={downloadAll}
              className="mb-2 w-full rounded-xl bg-amber-400 px-4 py-3 text-base font-bold text-slate-900 shadow-lg shadow-amber-400/20 transition active:scale-[0.99] disabled:opacity-50"
            >
              {busy ? "Сохранение…" : "Скачать все детали"}
            </button>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {exportList.map((p) => (
                <button
                  key={p.id}
                  onClick={() => downloadOne(p.id)}
                  className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-left active:bg-white/10"
                >
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <span className="h-3 w-3 rounded-full border border-white/20" style={{ background: "#" + p.color.toString(16).padStart(6, "0") }} />
                    {p.title}
                  </div>
                  <div className="truncate text-[11px] text-slate-500">{p.file}</div>
                </button>
              ))}
            </div>
            <ul className="mt-3 space-y-1 text-xs leading-relaxed text-slate-400">
              <li>• Карточка выгружается лицом вниз, как в исходном макросе. Для двух цветов вставьте смену филамента или загрузите «Основа» и «QR и текст» вместе как одну сборку.</li>
              {model && model.info.pinLen > 0 && (
                <li>• Ось петли: пруток 1.75 мм, длина <b className="text-slate-200">{model.info.pinLen.toFixed(1)} мм</b> (оплавьте торцы). Длина ножки: {model.info.legLen.toFixed(1)} мм.</li>
              )}
              {model && model.info.qrModules > 0 && (
                <li>• QR: {model.info.qrModules}×{model.info.qrModules} модулей, содержимое: <span className="break-all font-mono text-slate-300">{model.info.qrData}</span></li>
              )}
            </ul>
          </div>
        </div>

        {/* ----------- Настройки ----------- */}
        <div className="space-y-3">
          <Section title="Текст и телефон" icon="✏️">
            <TextField label="Строка 1" value={params.line1} onChange={(v) => set("line1", v)} placeholder="ПОЗВОНИ" />
            <TextField label="Строка 2" value={params.line2} onChange={(v) => set("line2", v)} placeholder="ЕСЛИ МЕШАЕТ" />
            <TextField label="Номер телефона" value={params.phone} onChange={(v) => set("phone", v)} placeholder="8 911 702-08-09" hint="Пустая строка — не выводится. Каждая строка подгоняется по ширине." />
          </Section>

          <Section title="QR-код" icon="🔳">
            <Segmented
              value={params.qrMode}
              onChange={(v) => set("qrMode", v)}
              options={[
                { v: "phone", label: "Из телефона" },
                { v: "custom", label: "Свой текст" },
                { v: "off", label: "Без QR" },
              ]}
            />
            {params.qrMode === "phone" && (
              <div className="rounded-xl bg-slate-950/70 px-3 py-2 text-sm text-slate-400">
                Содержимое: <span className="font-mono text-slate-200">{payload || "— введите номер —"}</span>
              </div>
            )}
            {params.qrMode === "custom" && (
              <TextField label="Содержимое QR" value={params.qrCustom} onChange={(v) => set("qrCustom", v)} placeholder="https://… или tel:+7…" hint="Любой текст или ссылка." />
            )}
            {params.qrMode !== "off" && (
              <div className="grid grid-cols-2 gap-3">
                <NumField label="Размер QR" value={params.qrSize} onChange={(v) => set("qrSize", v)} min={15} max={params.cardH - 6} />
                <NumField label="Зазор QR–текст" value={params.gapQr} onChange={(v) => set("gapQr", v)} min={0} />
              </div>
            )}
          </Section>

          <Section title="Подставка (ножка)" icon="🦵">
            <Toggle label="Откидная ножка на петле" value={params.stand} onChange={(v) => set("stand", v)} hint="Выключено — карточка без ножки и без ушек петли." />
            {params.stand && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <NumField label="Наклон таблички" value={params.standTilt} onChange={(v) => set("standTilt", v)} unit="°" min={5} max={40} />
                  <NumField label="Угол упора" value={params.openAngle} onChange={(v) => set("openAngle", v)} unit="°" min={25} max={50} />
                  <NumField label="Ширина ножки" value={params.legW} onChange={(v) => set("legW", v)} min={15} max={params.cardW - 15} />
                  <NumField label="Хвост-упор" value={params.tailLen} onChange={(v) => set("tailLen", v)} min={3} step={0.5} />
                  <NumField label="Высота петли" value={params.hingePos} onChange={(v) => set("hingePos", v)} unit="доля" step={0.02} min={0.4} max={0.9} />
                  <NumField label="Толщина ножки" value={params.legT} onChange={(v) => set("legT", v)} step={0.2} min={1} />
                </div>
                <div>
                  <Label hint="«Плашмя» — под хвостом нужны поддержки. «На ребре» — без поддержек, но нужен brim.">Как печатать ножку</Label>
                  <Segmented value={params.legPrint} onChange={(v) => set("legPrint", v)} options={[{ v: "flat", label: "Плашмя" }, { v: "edge", label: "На ребре" }]} />
                </div>
              </>
            )}
          </Section>

          <Section title="Карточка и вставка" icon="🪪">
            <div>
              <Label hint="«Заподлицо» — QR и текст вдавлены в основу (2 цвета). «Рельеф» — выступают над основой.">Режим</Label>
              <Segmented value={params.mode} onChange={(v) => set("mode", v)} options={[{ v: "flat", label: "Заподлицо" }, { v: "raised", label: "Рельеф" }]} />
            </div>
            <NumField
              label={params.mode === "flat" ? "Глубина погружения текста и QR" : "Высота рельефа"}
              value={params.relief}
              onChange={(v) => set("relief", v)}
              step={0.1}
              min={0.1}
              max={params.baseT - 0.3}
              hint="По умолчанию 0.4 мм — вдвое меньше прежних 0.8 мм."
            />
            {params.mode === "raised" && (
              <Toggle label="QR и текст — отдельным телом" value={params.separate} onChange={(v) => set("separate", v)} />
            )}
            <div className="grid grid-cols-2 gap-3">
              <NumField label="Ширина" value={params.cardW} onChange={(v) => set("cardW", v)} min={60} />
              <NumField label="Высота" value={params.cardH} onChange={(v) => set("cardH", v)} min={30} />
              <NumField label="Толщина основы" value={params.baseT} onChange={(v) => set("baseT", v)} step={0.2} min={1} />
              <NumField label="Радиус углов" value={params.cornerR} onChange={(v) => set("cornerR", v)} min={0} />
              <NumField label="Зазор строк" value={params.gapLines} onChange={(v) => set("gapLines", v)} step={0.5} min={0} />
            </div>
          </Section>

          <Section title="Петля: допуски" icon="⚙️" open={false}>
            <div className="grid grid-cols-2 gap-3">
              <NumField label="Радиус втулки" value={params.barrelR} onChange={(v) => set("barrelR", v)} step={0.1} min={1.5} />
              <NumField label="Радиус прутка" value={params.pinR} onChange={(v) => set("pinR", v)} step={0.025} min={0.5} />
              <NumField label="Зазор во втулке" value={params.pinClear} onChange={(v) => set("pinClear", v)} step={0.05} min={0} />
              <NumField label="Зазор в ушках" value={params.lugClear} onChange={(v) => set("lugClear", v)} step={0.05} min={0} />
              <NumField label="Зазор по оси" value={params.axial} onChange={(v) => set("axial", v)} step={0.1} min={0} />
              <NumField label="Толщина ушек" value={params.lugW} onChange={(v) => set("lugW", v)} step={0.5} min={1.5} />
              <NumField label="Зазор ножки" value={params.legGap} onChange={(v) => set("legGap", v)} step={0.1} min={0.2} />
            </div>
          </Section>

          <Section title="Установка на Android" icon="📱" open={false}>
            <div className="space-y-2 text-sm leading-relaxed text-slate-300">
              <p><b className="text-slate-100">Как приложение (без APK):</b> откройте страницу в Chrome на телефоне → меню ⋮ → «Установить приложение» или «Добавить на главный экран». Приложение работает автономно, параметры сохраняются на устройстве.</p>
              <p><b className="text-slate-100">Настоящий APK:</b> в проекте лежит файл <span className="font-mono text-amber-300">.github/workflows/android-apk.yml</span>. Загрузите проект на GitHub → вкладка Actions → «Build Android APK» → Run workflow. Через несколько минут скачайте <span className="font-mono">app-debug.apk</span> из Artifacts и установите на телефон (разрешите установку из неизвестных источников). Подробности — в <span className="font-mono">BUILD_APK.md</span>.</p>
              <p className="text-xs text-slate-500">В APK кнопки «Скачать» открывают системное меню «Поделиться», откуда STL можно сохранить в файлы или отправить на компьютер.</p>
            </div>
          </Section>

          <p className="pb-6 text-center text-xs text-slate-600">Геометрия повторяет макрос FreeCAD: основа, вставка QR/текста, ножка с упорным хвостом, ушки и ось 1.75 мм.</p>
        </div>
      </main>
    </div>
  );
}
