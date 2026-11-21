import { normalizeScroll } from './scroll-model.js';
import './messages.js';
import { t, applyTranslations } from '../../i18n/index.js';
import slices from './slices.json' with { type: 'json' };
import templates from './templates.json' with { type: 'json' };
import appearance from './appearance.json' with { type: 'json' };

export const PRESS = 'Opacity on active and disabled; white focus outline';
export const ALONG = 'Monochrome CSS track and fill';
export const PALETTE = [
 {name:'black',value:'#000000'}, {name:'white',value:'#ffffff'},
 {name:'transparent',value:'transparent'},
];
/** All original frames, grouped by source; PNG alpha is preserved. */
export const FRAME_GROUPS = [
  {
    "title": "Рамки",
    "variant": "border",
    "prefix": "panel-border",
    "ink": "light",
    "files": [
      "panel-border-000.png",
      "panel-border-001.png",
      "panel-border-002.png",
      "panel-border-003.png",
      "panel-border-004.png",
      "panel-border-005.png",
      "panel-border-006.png",
      "panel-border-007.png",
      "panel-border-008.png",
      "panel-border-009.png",
      "panel-border-010.png",
      "panel-border-011.png",
      "panel-border-012.png",
      "panel-border-013.png",
      "panel-border-014.png",
      "panel-border-015.png",
      "panel-border-016.png",
      "panel-border-017.png",
      "panel-border-018.png",
      "panel-border-019.png",
      "panel-border-020.png",
      "panel-border-021.png",
      "panel-border-022.png",
      "panel-border-023.png",
      "panel-border-024.png",
      "panel-border-025.png",
      "panel-border-026.png",
      "panel-border-027.png",
      "panel-border-028.png",
      "panel-border-029.png",
      "panel-border-030.png",
      "panel-border-031.png"
    ]
  },
  {
    "title": "Панели",
    "variant": "panel",
    "prefix": "panel",
    "ink": "dark",
    "files": [
      "panel-000.png",
      "panel-001.png",
      "panel-002.png",
      "panel-003.png",
      "panel-004.png",
      "panel-005.png",
      "panel-006.png",
      "panel-007.png",
      "panel-008.png",
      "panel-009.png",
      "panel-010.png",
      "panel-011.png",
      "panel-012.png",
      "panel-013.png",
      "panel-014.png",
      "panel-015.png",
      "panel-016.png",
      "panel-017.png",
      "panel-018.png",
      "panel-019.png",
      "panel-020.png",
      "panel-021.png",
      "panel-022.png",
      "panel-023.png",
      "panel-024.png",
      "panel-025.png",
      "panel-026.png",
      "panel-027.png",
      "panel-028.png",
      "panel-029.png",
      "panel-030.png",
      "panel-031.png"
    ]
  },
  {
    "title": "Прозрачный центр",
    "variant": "transparent-center",
    "prefix": "panel-transparent-center",
    "ink": "dark",
    "files": [
      "panel-transparent-center-000.png",
      "panel-transparent-center-001.png",
      "panel-transparent-center-002.png",
      "panel-transparent-center-003.png",
      "panel-transparent-center-004.png",
      "panel-transparent-center-005.png",
      "panel-transparent-center-006.png",
      "panel-transparent-center-007.png",
      "panel-transparent-center-008.png",
      "panel-transparent-center-009.png",
      "panel-transparent-center-010.png",
      "panel-transparent-center-011.png",
      "panel-transparent-center-012.png",
      "panel-transparent-center-013.png",
      "panel-transparent-center-014.png",
      "panel-transparent-center-015.png",
      "panel-transparent-center-016.png",
      "panel-transparent-center-017.png",
      "panel-transparent-center-018.png",
      "panel-transparent-center-019.png",
      "panel-transparent-center-020.png",
      "panel-transparent-center-021.png",
      "panel-transparent-center-022.png",
      "panel-transparent-center-023.png",
      "panel-transparent-center-024.png",
      "panel-transparent-center-025.png",
      "panel-transparent-center-026.png",
      "panel-transparent-center-027.png",
      "panel-transparent-center-028.png",
      "panel-transparent-center-029.png",
      "panel-transparent-center-030.png",
      "panel-transparent-center-031.png"
    ]
  }
].map(group => ({...group, skins:Array.from({length:32},(_,index)=>{
 const number=String(index).padStart(3,'0');
 return {variant:`${group.variant}-${number}`,asset:group.files[index],ink:group.ink,
  label:`${group.title} ${String(index).padStart(3,'0')}`};
})}));
export const FRAME_SKINS = FRAME_GROUPS.flatMap(group=>group.skins);
const FRAME_OPTIONS = [...FRAME_SKINS, {variant:'none',label:'Без подложки'}];
/** Old saved layouts retain their shape, with monochrome rendering. */
export const LEGACY_VARIANTS = {
 brown:'border-000', red:'border-006', grey:'border-001',
 'brown-dark':'border-005', 'grey-dark':'border-016', gold:'border-021', bronze:'border-027',
};
export const resolveFrameVariant = variant => LEGACY_VARIANTS[variant] || variant;

export const COMPONENTS = [
  {
    "id": "button",
    "name": "Кнопка",
    "className": "k-btn",
    "scale": "slice",
    "assets": [],
    "states": [
      "default",
      "hover",
      "active",
      "disabled"
    ],
    "press": "Фокус — белый контур; нажатие и недоступность — изменение прозрачности.",
    "note": "Kenney Fantasy UI Borders: исходные чёрно-белые изображения и прозрачность. Поведение и ARIA сохранены."
  },
  {
    "id": "icon-button", name: 'Кнопка с иконкой', className: 'k-btn k-icon-button',
    scale: 'slice', assets: [],
    parts: [{part:'icon',className:'k-button-icon',assets:[],scale:'fixed'}],
    states: ['default','hover','active','focus','on','off','disabled'],
    press: 'Стандартная кнопка с иконкой; состояния on/off меняют пиктограмму.',
    note: 'Квадратная кнопка с рамкой и отдельным местом для иконки. Подпись доступна для чтения с экрана.'
  },
  {
    "id": "field",
    "name": "Поле",
    "className": "k-field",
    "scale": "stretch",
    "assets": [],
    "parts": [
      {
        "part": "caption",
        "className": "k-field-caption",
        "assets": [],
        "scale": "fixed"
      },
      {
        "part": "box",
        "className": "k-field-box",
        "assets": [],
        "scale": "stretch"
      },
      {
        "part": "input",
        "className": "k-field-input",
        "assets": [],
        "scale": "fixed"
      }
    ],
    "states": [
      "default",
      "focus",
      "disabled"
    ],
    "press": "При наведении линии становятся ярче; фокус выделяет двойную рамку.",
    "note": "Прозрачное CSS-поле с тонкими двойными линиями и ромбами в стиле флажков и ползунков. Без изображений и подложек."
  },
  {
    "id": "stepper",
    "name": "Счётчик",
    "className": "k-stepper",
    "scale": "stretch",
    "assets": [],
    "parts": [
      {
        "part": "dec",
        "className": "k-stepper-button",
        "assets": [],
        "scale": "stretch"
      },
      {
        "part": "box",
        "className": "k-field-box",
        "assets": [],
        "scale": "stretch"
      },
      {
        "part": "input",
        "className": "k-field-input",
        "assets": [],
        "scale": "fixed"
      },
      {
        "part": "inc",
        "className": "k-stepper-button",
        "assets": [],
        "scale": "stretch"
      }
    ],
    "states": [
      "default",
      "hover",
      "active",
      "focus",
      "disabled"
    ],
    "press": "Наведение и фокус подсвечивают ромб; нажатие заполняет его.",
    "note": "CSS-счётчик с ромбовидными кнопками и прозрачным полем с двойными линиями. Без изображений и подложек."
  },
  {
    "id": "checkbox",
    "name": "Флажок",
    "className": "k-checkbox",
    "scale": "fixed",
    "assets": [],
    "parts": [
      {"part":"mark","className":"k-check","assets":[],"scale":"fixed"},
      {"part":"caption","className":"k-checkbox-caption","assets":[],"scale":"fixed"}
    ],
    "states": ["empty","checked","hover","active","focus","disabled"],
    "press": "Клик по ромбу или подписи, Space и Enter переключают значение.",
    "note": "Чёрно-белый CSS-ромб с внутренним ромбом при включении и видимой подписью. Без PNG, галочек и крестиков."
  },
  {
    "id": "choice",
    "name": "Выбор одного",
    "className": "k-choice",
    "scale": "fixed",
    "assets": [],
    "parts": [
      {
        "part": "option",
        "className": "k-choice-option",
        "assets": [],
        "scale": "fixed"
      },
      {
        "part": "mark",
        "className": "k-check",
        "assets": [],
        "scale": "fixed"
      }
    ],
    "states": [
      "empty",
      "checked"
    ],
    "press": "Фокус — белый контур; нажатие и недоступность — изменение прозрачности.",
    "note": "Kenney Fantasy UI Borders: исходные чёрно-белые изображения и прозрачность. Поведение и ARIA сохранены."
  },
  {
    "id": "crumbs",
    "name": "Хлебные крошки",
    "className": "k-crumbs",
    "scale": "fixed",
    "assets": [],
    "states": [
      "default"
    ],
    "press": "Фокус — белый контур; нажатие и недоступность — изменение прозрачности.",
    "note": "Kenney Fantasy UI Borders: исходные чёрно-белые изображения и прозрачность. Поведение и ARIA сохранены."
  },
  {
    "id": "dropdown",
    "name": "Выпадающий список",
    "className": "k-dropdown",
    "scale": "css",
    "assets": [],
    "parts": [
      {
        "part": "trigger",
        "className": "k-dropdown-trigger",
        "assets": [],
        "scale": "css"
      },
      {
        "part": "menu",
        "className": "k-dropdown-menu",
        "assets": [],
        "scale": "css"
      },
      {
        "part": "option",
        "className": "k-menu-option",
        "assets": [],
        "scale": "fixed"
      }
    ],
    "states": [
      "closed",
      "open"
    ],
    "press": "Фокус — белый контур; нажатие и недоступность — изменение прозрачности.",
    "note": "Лёгкий список без текстурной подложки и рамки. Тонкая линия, стрелка и отметка выбранного пункта."
  },
  {
    "id": "slider",
    "name": "Ползунок",
    "className": "k-slider",
    "scale": "slice",
    "assets": [],
    "parts": [
      {
        "part": "caption",
        "className": "k-slider-caption",
        "assets": [],
        "scale": "fixed"
      },
      {
        "part": "control",
        "className": "k-slider-input",
        "assets": [],
        "scale": "slice"
      },
      {
        "part": "value",
        "className": "k-readout",
        "assets": [],
        "scale": "fixed"
      }
    ],
    "states": [
      "default",
      "active",
      "disabled"
    ],
    "press": "Фокус — белый контур; нажатие и недоступность — изменение прозрачности.",
    "note": "CSS-ползунок: две тонкие линии и ромбовидный бегунок. Внутренний ромб заполняется при наведении, фокусе и нажатии. Нативный range сохраняет перетаскивание и клавиатуру."
  },
  {
    "id": "progress",
    "name": "Полоса прогресса",
    "className": "k-progress",
    "scale": "slice",
    "assets": [],
    "parts": [
      {
        "part": "track",
        "className": "k-progress-track",
        "assets": [],
        "scale": "slice"
      },
      {
        "part": "fill",
        "className": "k-progress-fill",
        "assets": [],
        "scale": "slice"
      }
    ],
    "states": [
      "default"
    ],
    "press": "Фокус — белый контур; нажатие и недоступность — изменение прозрачности.",
    "note": "Kenney Fantasy UI Borders: исходные чёрно-белые изображения и прозрачность. Поведение и ARIA сохранены."
  },
  {
    "id": "scroll",
    "name": "Скроллбар",
    "className": "k-scroll",
    "scale": "stretch",
    "assets": [],
    "parts": [
      {
        "part": "track",
        "className": "k-scroll-track",
        "assets": [],
        "scale": "stretch"
      },
      {
        "part": "thumb",
        "className": "k-scroll-thumb",
        "assets": [],
        "scale": "stretch"
      }
    ],
    "states": [
      "default",
      "active",
      "focus",
      "disabled"
    ],
    "press": "Тонкие направляющие и ромбовидный захват; при наведении и фокусе бегунок становится ярче.",
    "note": "Полоса прокрутки на CSS без подложки и градиента. Самостоятельный scrollbar: горизонтальный или вертикальный, с задаваемыми диапазоном, положением и видимой долей. Без области содержимого."
  },
  {
    "id": "tooltip",
    "name": "Подсказка",
    "className": "k-tip",
    "scale": "stretch",
    "assets": [],
    "parts": [
      {
        "part": "trigger",
        "className": "k-btn",
        "assets": [],
        "scale": "stretch"
      },
      {
        "part": "bubble",
        "className": "k-tip-bubble",
        "assets": [],
        "scale": "stretch"
      }
    ],
    "states": [
      "closed",
      "open"
    ],
    "press": "Появляется у указателя; Escape закрывает подсказку.",
    "note": "Чёрное поле с боковым фейдом 30 px, тонкими линиями и ромбом сверху. Следует за указателем и учитывает края экрана."
  }
];

for (const component of COMPONENTS) {
 if (['button','icon-button'].includes(component.id)) {
  component.skins=FRAME_OPTIONS;
  component.assets=FRAME_SKINS.map(skin=>skin.asset);
 }
 if (['slider','progress'].includes(component.id)) component.skins=[{variant:'white',label:'Чёрно-белый'}];
}

/** Границы 9-slice по имени файла в assets/. Источник — slices.json. */
export const SLICES = slices;

for (const component of COMPONENTS) {
	for (const skin of component.skins ?? []) {
		const edge = slices[skin.asset];
		if (!edge) continue;
		skin.border = edge;
		delete skin.slice;
	}
}

/** @param {string} id */
export function findComponent(id) {
	return COMPONENTS.find((item) => item.id === id) ?? null;
}

/** Resolve against the library, including builds hosted in a subdirectory. */
export const assetUrl = (file) => new URL(`../../../assets/ui/toolkit/${file}`, import.meta.url).href;
let sequence = 0;
/** Create isolated markup; every instance gets unique ARIA and opener references.
 * @param {string} id
 * @returns {DocumentFragment}
 */
export function createComponent(id, options = {}) {
 const spec = findComponent(id);
 if (!spec) throw new Error(`Unknown toolkit component: ${id}`);
 const template = document.createElement('template');
 template.innerHTML = spec.template;
 const ids = new Map();
 for (const el of template.content.querySelectorAll('[id]')) {
  const old = el.id; el.id = `k-${++sequence}-${old}`; ids.set(old, el.id);
 }
 for (const el of template.content.querySelectorAll('*')) {
  for (const attr of ['for','aria-controls','aria-labelledby','aria-describedby']) {
   if (el.hasAttribute(attr)) el.setAttribute(attr, el.getAttribute(attr).split(' ').map((v) => ids.get(v) || v).join(' '));
  }
 }
 applyTranslations(template.content);
 for (const el of template.content.querySelectorAll('[data-k-i18n-label]')) el.setAttribute('aria-label',t(el.dataset.kI18nLabel));
 for (const el of template.content.querySelectorAll('[data-k-i18n-value]')) el.value=t(el.dataset.kI18nValue);
 const root = template.content.querySelector(`[data-k-id="${id}"]`);
 if (options.appearance !== false) applyComponentAppearance(root, options.appearance ?? appearance.components[id] ?? {});
 return template.content;
}
for (const spec of COMPONENTS) {
 spec.template = templates[spec.id];
 spec.events = ['k-change', 'k-action'];
}

/** The editable surface of a composite component is distinct from its demo opener. */
function appearanceSurfaces(root) {
 const parts = (name) => [...root.querySelectorAll(`[data-k-part="${name}"]`)];
 switch (root.dataset.kId) {
  case 'stepper': return parts('box');
  case 'choice': return parts('mark');
  case 'tooltip': return parts('bubble');
  case 'dropdown': return parts('trigger');
  default: return [root];
 }
}
export function getComponentSkins(id) {
 if (!findComponent(id)) return [];
 if (['tooltip','dropdown'].includes(id)) return [];
 const aliases = {choice:'checkbox'};
 return findComponent(aliases[id] || id)?.skins ?? [];
}

export function getDefaultAppearance(id) {
 const fragment = createComponent(id, {appearance:false});
 const root = fragment.querySelector(`[data-k-id="${id}"]`);
 return {variant:appearanceSurfaces(root)[0]?.dataset.kVariant || '',width:null,height:null,text:'',...(id==='scroll'?{scroll:normalizeScroll()}: {})};
}
export function getSavedAppearance(id) {
 return structuredClone(appearance.components[id] || {});
}
export function componentTextTarget(root) {
 return root.querySelector('[data-k-part="caption"], [data-k-part="text"], [data-k-part="title"]') || root.querySelector('[data-i18n]') || [...root.querySelectorAll('button,p,a')].find((el)=>el.textContent.trim()) || root;
}
/** Apply saved visual defaults, including standalone scrollbar configuration. */
export function applyComponentAppearance(root, settings = {}) {
 if (root.dataset.kId === 'scroll') {
  if(settings.scroll) {
   const config=normalizeScroll(settings.scroll);
   for(const [key,value] of Object.entries({'aria-orientation':config.orientation,'aria-valuemin':config.min,'aria-valuemax':config.max,'aria-valuenow':config.value,'data-k-visible-ratio':config.visibleRatio})) root.setAttribute(key,String(value));
  }
 }
 if (settings.variant && root.dataset.kId !== 'scroll' && !['checkbox','choice','field','stepper','tooltip','dropdown'].includes(root.dataset.kId)) for (const surface of appearanceSurfaces(root)) surface.dataset.kVariant = settings.variant;
 for (const surface of appearanceSurfaces(root)) for (const side of ['left','right','top','bottom']) surface.style.setProperty(`--k-fade-${side}`, `${settings.fade?.[side] || 0}px`);
 if (['button','icon-button'].includes(root.dataset.kId)) for (const side of ['top','right','bottom','left']) {
  const border=settings.border?.[side];
  if(Number.isInteger(border) && border>=0 && border<=256)root.style.setProperty(`--k-border-${side}`,`${border}px`);
  else root.style.removeProperty(`--k-border-${side}`);
  const value=settings.padding?.[side];
  if(Number.isInteger(value) && value>=0 && value<=256)root.style.setProperty(`padding-${side}`,`${value}px`);
  else root.style.removeProperty(`padding-${side}`);
 }
 for (const dimension of ['width','height']) if (settings[dimension] > 0) root.style[dimension] = `${settings[dimension]}px`;
 if (settings.text) {
  if (['progress','scroll'].includes(root.dataset.kId)) {
   root.removeAttribute('data-k-i18n-label'); root.setAttribute('aria-label',settings.text);
  } else {
   const target = componentTextTarget(root); target.removeAttribute('data-i18n'); target.textContent = settings.text;
  }
 }
}
