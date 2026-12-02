// The new game screen: how the sides line up (one vs one, two vs two or a free-for-all), the computer
// in each seat (its difficulty, or closed), map, starting resources and units, game speed, fog of war and weather,
// before a game against the computer (or a match to watch). The last choices are remembered.
import { DEFAULT_EMBLEM, isEmblem } from '../../data/emblem.ts';
import { emblemChoices, myEmblem, setMyEmblem } from '../../components/emblem/emblem.ts';
import { AI_LEVEL, DEFAULT_SETUP, FOG_MODES, LANDS, MAPS, MODES, RANDOM_MAP, SEASONS_MODES, WEATHER_MODES, isLandPick, isMapId, isSeasonsMode, mapOptions, mapPickOf, DAYNIGHT_MODES, isDayNightMode, isFogMode, isWeatherMode, SPEEDS, START_ARMY, START_RESOURCES, isMode, isSeatPick, playable, type Difficulty, type GameSetup, type Mode, type SeatPick } from '../../data/setup.ts';
import { closeModal, openModal } from '../../components/modal/modal.ts';
import { seatRows } from '../../components/seats/seats.ts';
import { mapGridMarkup, mapPickerMarkup, mountMapPicker } from '../../components/map_picker/map_picker.ts';

const SETUP_KEY = 'killcraft.setup';

interface Choice { value: string; label: string; title?: string }

// Each setting is one row at every width; phones show the short label so the row fits in 320px.
// Rows are plain divs (not fieldset/legend), which Safari lays out like every other browser.
const rowLabel = (label: string, short = label): string => short === label
  ? `<span class="setup-label">${label}</span>`
  : `<span class="setup-label"><span class="setup-label-full">${label}</span><span class="setup-label-short">${short}</span></span>`;

const group = (name: string, label: string, choices: Choice[], short?: string): string => `
  <div class="setup-row setup-row--${name}">
    ${rowLabel(label, short)}
    <div class="ui-segmented" role="radiogroup" aria-label="${label}">
      ${choices.map((c) => `<label class="ui-segmented-option"${c.title ? ` title="${c.title}"` : ''}><input type="radio" autocomplete="off" name="setup-${name}" value="${c.value}"><span>${c.label}</span></label>`).join('')}
    </div>
  </div>`;

const MARKUP = `
  <h2 class="setup-title">New game</h2>
  <form class="setup-form">
    <div class="setup-row setup-row--emblem">
      ${rowLabel('Your emblem', 'Emblem')}
      ${emblemChoices('setup-emblem', DEFAULT_EMBLEM)}
    </div>
    ${group('mode', 'Players', Object.entries(MODES).map(([value, m]) => ({ value, label: m.short, title: m.desc })))}
    <p class="setup-hint setup-mode-desc"></p>
    <div class="seats setup-seats" role="group" aria-label="Seats"></div>
    <p class="setup-hint setup-seats-hint"></p>
    ${group('resources', 'Starting resources', Object.entries(START_RESOURCES).map(([value, r]) => ({ value, label: r.name })), 'Resources')}
    ${group('army', 'Starting units', Object.entries(START_ARMY).map(([value, a]) => ({ value, label: a.name, title: a.desc })), 'Units')}
    ${group('speed', 'Game speed', SPEEDS.map((s) => ({ value: String(s), label: `${s}x` })), 'Speed')}
    ${group('fog', 'Fog of war', Object.entries(FOG_MODES).map(([value, f]) => ({ value, label: f.name, title: f.desc })), 'Fog')}
    ${group('weather', 'Weather', Object.entries(WEATHER_MODES).map(([value, w]) => ({ value, label: w.name, title: w.desc })))}
    ${group('daynight', 'Day and night', Object.entries(DAYNIGHT_MODES).map(([value, d]) => ({ value, label: d.name, title: d.desc })), 'Day/night')}
    <div class="setup-row setup-row--map">
      <span class="setup-label">Map</span>
      ${mapPickerMarkup('class="setup-map-kind" name="setup-map" aria-label="Map"', mapOptions())}
    </div>
    ${mapGridMarkup()}
    <p class="setup-hint setup-map-desc"></p>
    <div class="setup-row setup-row--land">
      <span class="setup-label">Land</span>
      <select class="setup-map-kind setup-land" name="setup-land" aria-label="Land">
        ${Object.entries(LANDS).map(([value, l]) => `<option value="${value}" title="${l.desc}">${l.name}</option>`).join('')}
      </select>
    </div>
    ${group('seasons', 'Seasons', Object.entries(SEASONS_MODES).map(([value, m]) => ({ value, label: m.name, title: m.desc })))}
    <p class="setup-hint setup-seasons-desc"></p>
    <div class="setup-row" role="group" aria-label="Map number">
      ${rowLabel('Map number', 'Number')}
      <div class="setup-map">
        <input class="ui-text-field-input setup-seed" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" inputmode="numeric" pattern="[0-9]*" maxlength="7" placeholder="Random" aria-label="Map number (blank plays the map as it is)">
        <button type="button" class="ui-button ui-button--small ui-button--secondary setup-reroll" title="Pick a random map number: a new layout of this map">New layout</button>
      </div>
    </div>
  </form>
  <div class="ui-modal-actions">
    <button type="button" class="ui-button ui-button--secondary setup-back">Back</button>
    <button type="button" class="ui-button setup-start">Start</button>
  </div>
`;

/** The saved choice for day and night (online games and resumed games use it too: it only changes the look). */
export function savedDayNight(): GameSetup['daynight'] {
  return load().daynight;
}

function load(): GameSetup {
  try {
    const s = JSON.parse(localStorage.getItem(SETUP_KEY) ?? '{}') as Partial<GameSetup>;
    const old = s as Partial<GameSetup> & { difficulty?: Difficulty; foes?: number };
    const out = { ...DEFAULT_SETUP, ...s };
    // choices saved before seats existed: one difficulty for every computer, one or three opponents
    if (!s.mode && old.foes === 3) out.mode = 'ffa';
    if (!s.seats && old.difficulty && old.difficulty in AI_LEVEL) out.seats = [old.difficulty, old.difficulty, old.difficulty, old.difficulty];
    // drop anything a newer version no longer offers
    if (!isMode(out.mode)) out.mode = DEFAULT_SETUP.mode;
    out.seats = Array.from({ length: 4 }, (_, t) => (Array.isArray(out.seats) && isSeatPick(out.seats[t]) ? out.seats[t] : DEFAULT_SETUP.seats[t]));
    if (!(out.resources in START_RESOURCES)) out.resources = DEFAULT_SETUP.resources;
    if (!(out.army in START_ARMY)) out.army = DEFAULT_SETUP.army;
    if (!SPEEDS.includes(out.speed)) out.speed = DEFAULT_SETUP.speed;
    // fog was on/off at first, then 'show' (now Reveal)
    const fog = out.fog as unknown;
    out.fog = fog === false ? 'off' : isFogMode(fog) ? fog : DEFAULT_SETUP.fog;
    if (!isWeatherMode(out.weather)) out.weather = DEFAULT_SETUP.weather;
    if (!isDayNightMode(out.daynight)) out.daynight = DEFAULT_SETUP.daynight;
    if (!isLandPick(out.land)) out.land = DEFAULT_SETUP.land;
    if (!isSeasonsMode(out.seasons)) out.seasons = DEFAULT_SETUP.seasons;
    // maps were shapes with a Terrain choice before they had names
    out.map = mapPickOf(out.map) ?? DEFAULT_SETUP.map;
    delete (out as { terrain?: unknown }).terrain;
    return out;
  } catch { return { ...DEFAULT_SETUP }; }
}

function save(s: GameSetup): void {
  try { localStorage.setItem(SETUP_KEY, JSON.stringify(s)); } catch { /* private mode: choices just aren't remembered */ }
}

export interface SetupOptions {
  onStart: (setup: GameSetup, watch: boolean) => void;
  onBack: () => void;
}

export type Setup = ReturnType<typeof mountSetup>;

export function mountSetup(root: HTMLElement, opts: SetupOptions) {
  root.innerHTML = MARKUP;
  const $ = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const form = $<HTMLFormElement>('.setup-form'), seed = $<HTMLInputElement>('.setup-seed'), title = $('.setup-title'), desc = $('.setup-mode-desc');
  const seatsEl = $('.setup-seats'), seatsHint = $('.setup-seats-hint'), startBtn = $<HTMLButtonElement>('.setup-start');
  const mapSel = $<HTMLSelectElement>('.setup-map-kind'), mapDesc = $('.setup-map-desc');
  const landSel = $<HTMLSelectElement>('.setup-land'), seasonsDesc = $('.setup-seasons-desc');
  const mapPicker = mountMapPicker($('.map-picker'), $('.map-grid'));
  const showMap = () => {
    const named = isMapId(mapSel.value);
    mapDesc.textContent = named ? MAPS[mapSel.value as keyof typeof MAPS].desc : RANDOM_MAP.desc;
    seed.placeholder = named ? 'Its own' : 'Random';
    // seasons only pass on green land
    const land = landSel.value === 'map' ? (named ? MAPS[mapSel.value as keyof typeof MAPS].terrain : null) : landSel.value;
    seasonsDesc.textContent = radio('seasons') !== 'on' ? '' : land === 'snow' || land === 'desert' ? `No seasons on ${land === 'snow' ? 'snowy' : 'desert'} land: pick green land for them.` : land ? SEASONS_MODES.on.desc : 'Seasons pass if the map comes up green. ' + SEASONS_MODES.on.desc;
  };
  mapSel.addEventListener('change', showMap);
  landSel.addEventListener('change', showMap);
  let watch = false;
  /** the computer picked for each seat, kept while switching between modes */
  let seats: SeatPick[] = [...DEFAULT_SETUP.seats];

  const radio = (name: string): string => (form.querySelector<HTMLInputElement>(`input[name="setup-${name}"]:checked`)?.value ?? '');
  const set = (name: string, value: string) => {
    const r = form.querySelector<HTMLInputElement>(`input[name="setup-${name}"][value="${value}"]`);
    if (r) r.checked = true;
  };
  const mode = (): Mode => (isMode(radio('mode')) ? radio('mode') as Mode : DEFAULT_SETUP.mode);
  const closed = (): boolean[] => seats.map((p, t) => (t > 0 || watch) && p === 'closed');
  /** Draw the seats for the chosen mode; a game needs someone on at least two sides. */
  const showSeats = () => {
    const m = mode(), n = MODES[m].teams;
    desc.textContent = watch ? MODES[m].desc.replace('You against one computer.', 'Two computers against each other.') : MODES[m].desc;
    seatsEl.innerHTML = seatRows(m, Array.from({ length: n }, (_, t) => t === 0 && !watch
      ? { team: t, kind: 'person' as const, name: 'You', you: true, editable: false, emblem: myEmblem() }
      : { team: t, kind: seats[t] === 'closed' ? 'closed' as const : 'computer' as const, level: seats[t] === 'closed' ? undefined : seats[t], editable: true }));
    seatsEl.querySelectorAll<HTMLSelectElement>('.seat-select').forEach((sel) => {
      const t = Number(sel.name.slice(5));
      sel.title = AI_LEVEL[sel.value as Difficulty]?.desc ?? 'Nobody plays this corner';
      // a one-on-one game has nobody to close
      if (m === '1v1') sel.querySelector('option[value="closed"]')?.remove();
      sel.addEventListener('change', () => { if (isSeatPick(sel.value)) seats[t] = sel.value; showSeats(); });
    });
    const ok = m === '1v1' || playable(m, closed().slice(0, n));
    seatsHint.textContent = ok ? '' : 'Put a computer on the other side.';
    startBtn.disabled = !ok;
  };

  const read = (): GameSetup => {
    const n = Number(seed.value.trim());
    return {
      mode: mode(),
      seats: mode() === '1v1' ? seats.map((p) => (p === 'closed' ? 'normal' : p)) : [...seats],
      seed: seed.value.trim() && Number.isFinite(n) ? Math.floor(Math.abs(n)) : null,
      resources: radio('resources') as GameSetup['resources'],
      army: radio('army') as GameSetup['army'],
      speed: Number(radio('speed')) || 1,
      fog: isFogMode(radio('fog')) ? radio('fog') as GameSetup['fog'] : DEFAULT_SETUP.fog,
      weather: isWeatherMode(radio('weather')) ? radio('weather') as GameSetup['weather'] : DEFAULT_SETUP.weather,
      daynight: isDayNightMode(radio('daynight')) ? radio('daynight') as GameSetup['daynight'] : DEFAULT_SETUP.daynight,
      map: mapPickOf(mapSel.value) ?? DEFAULT_SETUP.map,
      land: isLandPick(landSel.value) ? landSel.value : DEFAULT_SETUP.land,
      seasons: radio('seasons') === 'on' ? 'on' : 'off',
    };
  };

  form.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    // your emblem is remembered on this device at once (online games use it too)
    if (t.name === 'setup-emblem' && isEmblem(t.value)) { setMyEmblem(t.value); showSeats(); }
  });
  form.addEventListener('change', (e) => { if ((e.target as HTMLElement).matches('input[name="setup-mode"]')) showSeats(); if ((e.target as HTMLElement).matches('input[name="setup-seasons"]')) showMap(); });
  form.addEventListener('submit', (e) => e.preventDefault());
  seed.addEventListener('input', () => { seed.value = seed.value.replace(/\D/g, ''); });
  $('.setup-reroll').addEventListener('click', () => { seed.value = String(Math.floor(Math.random() * 1e6)); });
  $('.setup-back').addEventListener('click', () => { closeModal(root); opts.onBack(); });
  $('.setup-start').addEventListener('click', () => {
    const s = read();
    // a typed map number is a one-off: next time starts on a random map again
    save({ ...s, seed: null });
    closeModal(root);
    opts.onStart(s, watch);
  });

  return {
    /** Show the screen; `watchAi` sets up a computer-only match to watch. */
    open(watchAi: boolean): void {
      watch = watchAi;
      const s = load();
      set('mode', s.mode);
      set('emblem', myEmblem());
      // a match to watch has no side of yours to wear it
      $('.setup-row--emblem').hidden = watchAi;
      seats = [...s.seats];
      set('resources', s.resources);
      set('army', s.army);
      set('speed', String(s.speed));
      set('fog', s.fog);
      set('weather', s.weather);
      set('daynight', s.daynight);
      mapSel.value = s.map;
      mapPicker.refresh();
      mapPicker.close();
      landSel.value = s.land;
      set('seasons', s.seasons);
      showMap();
      seed.value = '';
      title.textContent = watchAi ? 'Watch AI vs AI' : 'New game';
      showSeats();
      // spectators always see the whole map
      $('.setup-row--fog').hidden = watchAi;
      openModal(root);
      root.querySelector<HTMLElement>('.setup-start')?.focus();
    },
  };
}
