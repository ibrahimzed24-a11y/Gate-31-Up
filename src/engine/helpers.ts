// Whole-transition helpers that run on their own. A transition's own value wins; when it has none, this global default applies. Changed only in Settings.
export interface HelperDefaults { vocalOut: 'auto' | 'on' | 'off'; gradualBass: 'auto' | 'on' | 'off'; echoChecks: boolean; loudnessMatch: boolean; loopExtend: boolean; eqRecipe: boolean }
export const HELPER_FACTORY: HelperDefaults = { vocalOut: 'auto', gradualBass: 'auto', echoChecks: true, loudnessMatch: false, loopExtend: true, eqRecipe: false };
const KEY = 'g31-helpers';
let cur: HelperDefaults = { ...HELPER_FACTORY };
try { if (typeof localStorage !== 'undefined') { const j = JSON.parse(localStorage.getItem(KEY) || 'null'); if (j && typeof j === 'object') cur = { ...HELPER_FACTORY, ...j }; } } catch { /* storage blocked or bad value: factory defaults */ }
export const getHelpers = (): HelperDefaults => cur;
export function setHelpers(p: Partial<HelperDefaults>) { cur = { ...cur, ...p }; try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* storage blocked */ } }
export function resetHelpers() { cur = { ...HELPER_FACTORY }; try { localStorage.removeItem(KEY); } catch { /* */ } }
/** the transition's own on/off, else the Settings default */
export const helperOn = (own: boolean | undefined, key: 'echoChecks' | 'loudnessMatch' | 'loopExtend' | 'eqRecipe'): boolean => own ?? cur[key];
