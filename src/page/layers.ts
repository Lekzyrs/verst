// Слои страницы: холст и свет лампы между крупным текстом Zero Block и мелкими подписями.
// Вызывается только в браузере.
//
// Вердикт raise: Tilda даёт каждой .tn-elem z-index 3 правилом
// #rec<id> .tn-elem[data-elem-id="..."], а артборд контекста наложения не создаёт. Поэтому холст (5) и свет (4)
// лежат в body над всеми элементами блока, а подписи поднимаются на 10; !important нужен, потому что
// специфичность правила Tilda выше. Весь CSS приходит отсюда одним тегом style: странице хватает тега script.
//
// Холст и пятно лежат на странице, а не на окне: при прокрутке их двигает сам браузер, вместе с текстом, и скрипту делать
// нечего. Холст на окне (position: fixed) пришлось бы перерисовывать на каждое событие прокрутки, а на телефоне страница
// едет мимо скрипта: лампа отстаёт от подписей на десятки пикселей и догоняет их рывками.
// Спад остаётся на окне: он закрывает и поля, которые телефон показывает за краем страницы, а центр у него мягкий.
import type { Rect } from '../core/frame';
import { CANVAS_ID, SEL, VARS } from './contract';

export interface Layers {
  /** Холст занимает блок сцены (артборд, в котором стоит метка) и едет вместе с ним. Все координаты ниже считаются от его левого верхнего угла. */
  readonly canvas: HTMLCanvasElement;
  /** Рамка метки сцены в координатах холста: от прокрутки не зависит. zoom, которым Tilda масштабирует блок, в ней уже учтён. */
  stageRect(): Rect;
  /** lit 0..1: яркость света на странице; x, y: точка, вокруг которой спадает свет, в пикселях холста. */
  setLight(lit: number, xPx: number, yPx: number): void;
  /** Пятно света 200×200 с центром в начале координат холста; cssMatrix: значение transform, например matrix(a, b, c, d, x, y). null прячет пятно. */
  setPool(cssMatrix: string | null, opacity: number): void;
  /**
   * cb вызывается при смене размера окна и страницы, смене раскладки блока (размеры, inline-стиль и класс метки и артборда),
   * загрузке страницы и шрифтов. Прокрутка раскладку не меняет и cb не зовёт, если блок за это время не сдвинулся на странице.
   */
  onLayout(cb: () => void): void;
  dispose(): void;
}

const STYLE_ID = 'vs-layers';
const SHEET_ID = 'vs-page';
const FALLOFF_ID = 'vs-falloff';
const POOL_ID = 'vs-pool';
const MOVED = 0.05; // px: сдвиг блока на странице меньше этого считается погрешностью вычитания рамок

const CSS = [
  // Лист во всю страницу: по его краям режется пятно, иначе оно добавило бы странице прокрутки. z-index у листа нет:
  // контекста наложения он не создаёт, и холст с пятном встают между элементами блока сами.
  `#${SHEET_ID}{position:absolute;left:0;top:0;width:100%;overflow:hidden;pointer-events:none}`,
  `#${CANVAS_ID}{position:absolute;display:block;pointer-events:none;z-index:5}`,
  // Спад: вдали от точки света страница темнеет, сила растёт с яркостью.
  `#${FALLOFF_ID}{position:fixed;inset:0;pointer-events:none;z-index:4;opacity:var(${VARS.lit},0);` +
    `background:radial-gradient(ellipse 72% 82% at var(${VARS.lightX},60%) var(${VARS.lightY},75%),rgba(34,26,0,0) 30%,rgba(34,26,0,.34) 100%)}`,
  // Пятно: overlay высветляет цвет фона и оставляет тёмные буквы тёмными.
  `#${POOL_ID}{position:absolute;left:0;top:0;width:200px;height:200px;margin:-100px 0 0 -100px;pointer-events:none;z-index:4;opacity:0;` +
    `background:radial-gradient(closest-side,rgba(255,255,255,.98),rgba(255,255,255,.5) 42%,rgba(255,255,255,0) 100%);` +
    `mix-blend-mode:overlay;will-change:transform,opacity}`,
  `.t396__elem${SEL.label}{z-index:10 !important}`,
].join('\n');

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const round = (v: number, digits: number): number => Number(v.toFixed(digits));

/** null, если на странице нет метки сцены. Спад и лист с пятном и холстом встают в конец body, свет перед холстом. */
export function mountLayers(doc: Document): Layers | null {
  const stage = doc.querySelector<HTMLElement>(SEL.stage);
  const win = doc.defaultView;
  if (!stage || !win) return null;

  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  doc.head.append(style);

  const layer = (id: string): HTMLDivElement => {
    const el = doc.createElement('div');
    el.id = id;
    el.setAttribute('aria-hidden', 'true');
    return el;
  };
  const sheet = layer(SHEET_ID);
  const falloff = layer(FALLOFF_ID);
  const pool = layer(POOL_ID);
  const canvas = doc.createElement('canvas');
  canvas.id = CANVAS_ID;
  sheet.append(pool, canvas);
  doc.body.append(falloff, sheet);

  const root = doc.documentElement;
  const written = new Map<string, string>();
  const writeVar = (name: string, value: string): void => {
    if (written.get(name) === value) return;
    written.set(name, value);
    root.style.setProperty(name, value);
  };

  // Блок сцены: артборд, в котором стоит метка. Лампа и её тень из него не выходят, поэтому холсту хватает его рамки,
  // а высота артборда, в отличие от высоты окна, не меняется, пока телефон прячет и возвращает свою панель.
  const artboard = stage.closest('.t396__artboard');
  const block = artboard ?? stage;
  const placed = { left: 0, top: 0, width: 0, height: 0, tall: 0 };
  /** Растягивает лист на всю страницу и ставит холст и пятно на блок сцены. true, если что-то сдвинулось. */
  const place = (): boolean => {
    const page = sheet.getBoundingClientRect();
    const b = block.getBoundingClientRect();
    const next = {
      left: b.left - page.left,
      top: b.top - page.top,
      width: b.width,
      height: b.height,
      // Высота страницы берётся у html: лист в неё не входит и сам страницу не удлиняет.
      tall: Math.max(root.getBoundingClientRect().bottom, b.bottom) - page.top,
    };
    const keys = Object.keys(next) as Array<keyof typeof next>;
    if (keys.every((key) => Math.abs(next[key] - placed[key]) < MOVED)) return false;
    Object.assign(placed, next);
    const px = (v: number): string => `${round(v, 2)}px`;
    sheet.style.height = px(next.tall);
    canvas.style.left = pool.style.left = px(next.left);
    canvas.style.top = pool.style.top = px(next.top);
    canvas.style.width = px(next.width);
    canvas.style.height = px(next.height);
    return true;
  };

  // Спад лежит на окне, а точку света сцена даёт от холста: к ней прибавляется место холста в окне.
  let light: { x: number; y: number } | null = null;
  const aim = (): void => {
    if (!light) return;
    const at = canvas.getBoundingClientRect();
    writeVar(VARS.lightX, `${round(at.left + light.x, 1)}px`);
    writeVar(VARS.lightY, `${round(at.top + light.y, 1)}px`);
  };

  const callbacks = new Set<() => void>();
  let disposed = false;
  const emit = (): void => {
    place();
    aim();
    for (const cb of callbacks) cb();
  };
  // Прокрутка раскладку не меняет: холст и пятно едут со страницей сами, сцену перерисовывать незачем, и только спад
  // получает новую точку света. Но блок мог сдвинуться на странице без уведомлений (выше него что-то выросло, а высота
  // страницы осталась прежней): тогда слои встают на место и сцена кадрируется заново.
  const scrolled = (): void => {
    if (place()) emit();
    else aim();
  };
  place();
  // Tilda расставляет элементы своим скриптом уже после загрузки: размеры метки и артборда следит ResizeObserver,
  // а сдвиг без смены размера виден только по записи inline-стиля или класса. Такие записи идут пачками,
  // поэтому вызов по ним один на кадр. По html тот же ResizeObserver замечает, что изменилась высота страницы.
  const observer = new ResizeObserver(emit);
  observer.observe(stage);
  if (artboard) observer.observe(artboard);
  observer.observe(root);
  let frame = 0;
  const mutations = new MutationObserver(() => {
    if (frame === 0) frame = win.requestAnimationFrame(() => { frame = 0; emit(); });
  });
  const watched: MutationObserverInit = { attributes: true, attributeFilter: ['style', 'class'] };
  mutations.observe(stage, watched);
  if (artboard) mutations.observe(artboard, watched);
  win.addEventListener('resize', emit);
  win.addEventListener('scroll', scrolled, { passive: true });
  win.addEventListener('load', emit);
  void doc.fonts.ready.then(() => { if (!disposed) emit(); });

  return {
    canvas,
    stageRect() {
      const r = stage.getBoundingClientRect();
      const at = canvas.getBoundingClientRect();
      return { left: r.left - at.left, top: r.top - at.top, width: r.width, height: r.height };
    },
    setLight(lit, xPx, yPx) {
      writeVar(VARS.lit, String(round(clamp01(lit), 3)));
      light = { x: xPx, y: yPx };
      aim();
    },
    setPool(cssMatrix, opacity) {
      if (cssMatrix === null) {
        pool.style.opacity = '0';
        return;
      }
      pool.style.transform = cssMatrix;
      pool.style.opacity = String(round(clamp01(opacity), 3));
    },
    onLayout(cb) {
      callbacks.add(cb);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      callbacks.clear();
      observer.disconnect();
      mutations.disconnect();
      if (frame !== 0) win.cancelAnimationFrame(frame);
      win.removeEventListener('resize', emit);
      win.removeEventListener('scroll', scrolled);
      win.removeEventListener('load', emit);
      sheet.remove();
      falloff.remove();
      style.remove();
      for (const name of Object.values(VARS)) root.style.removeProperty(name);
    },
  };
}
