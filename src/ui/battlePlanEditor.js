import {PLAN_ACTIONS, PLAN_LOSS_THRESHOLDS, PLAN_TURNS} from '../core/battle-plan.js';
import {getLocale} from '../i18n/index.js';
import {escapeHtml} from './format.js';
import {createComponent, getSavedAppearance} from './toolkit/index.js';

export function mountBattlePlanEditor(panel, {toolkit, onChange}) {
 const locale = getLocale(), label = (ru, en) => locale === 'ru' ? ru : en;
 const heading = label('План боя', 'Battle plan');
 const turnLabel = turn => label(`${turn}-й ход`, `Turn ${turn}`);
 const assign = label('Назначить', 'Assign'), always = label('Безусловно', 'Unconditional');
 const kinds = ['stratagem', 'edict'];
 const kindLabel = {stratagem:label('Стратагема', 'Stratagem'), edict:label('Эдикт', 'Edict')};
 const thresholds = PLAN_LOSS_THRESHOLDS.filter(Boolean);
 const art = action => {
  const path = action.icon ?? 'assets/ui/pictogram-placeholder.svg';
  return `<span class="battle-plan-art"><img src="${escapeHtml(new URL(`../../${path}`, import.meta.url).href)}" alt="" draggable="false"></span>`;
 };

 panel.setAttribute('aria-labelledby', 'battle-plan-heading');
 panel.innerHTML = `
  <h3 id="battle-plan-heading" class="battle-plan-heading">${heading}</h3>
  <div class="battle-plan-slots">${PLAN_TURNS.map(turn => `
   <div class="battle-plan-position">
    <span id="battle-plan-turn-${turn}" class="battle-plan-turn">${turnLabel(turn)}</span>
   </div>`).join('')}</div>
  <dialog class="battle-plan-dialog" aria-labelledby="battle-plan-title">
   <form class="k-panel battle-plan-window" data-k-variant="border-022">
    <header class="battle-plan-window-heading">
     <span class="deployment-eyebrow">${heading}</span>
     <h2 id="battle-plan-title"></h2>
     <button type="button" class="k-stepper-button battle-plan-close" data-plan-close aria-label="${label('Закрыть', 'Close')}">×</button>
    </header>
    <div class="battle-plan-body">
     <section class="battle-plan-trigger" aria-labelledby="battle-plan-trigger-heading">
      <h3 class="deployment-section-title" id="battle-plan-trigger-heading">${label('Условие', 'Trigger')}</h3>
      <div data-plan-control="trigger"></div>
      <div class="battle-plan-loss" hidden>
       <h4>${label('Потери исходного состава', 'Losses among starting units')}</h4>
       <div data-plan-control="threshold"></div>
       <p class="battle-plan-hint" id="battle-plan-loss-hint">${label(
        'Порог проверяется в начале хода. Если потерь меньше, приказ пропускается.',
        'Losses are checked at the start of the turn. The order is skipped if losses are below the threshold.',
       )}</p>
      </div>
     </section>
     <section class="battle-plan-catalog" aria-labelledby="battle-plan-catalog-heading">
      <h3 class="deployment-section-title" id="battle-plan-catalog-heading">${label('Действие', 'Action')}</h3>
      <div data-plan-control="kind"></div>
      <div class="battle-plan-choices"></div>
     </section>
    </div>
    <p class="battle-plan-error menu-error" role="alert" hidden></p>
    <footer class="battle-plan-footer">
     <button type="button" class="k-action deployment-danger" data-plan-remove>${label('Очистить слот', 'Clear slot')}</button>
     <div class="battle-plan-commands">
      <button type="button" class="k-action" data-plan-close>${label('Отмена', 'Cancel')}</button>
     </div>
    </footer>
   </form>
  </dialog>`;

 const dialog = panel.querySelector('dialog'), form = dialog.querySelector('form');
 const choices = form.querySelector('.battle-plan-choices'), lossField = form.querySelector('.battle-plan-loss');
 const error = form.querySelector('.battle-plan-error'), remove = form.querySelector('[data-plan-remove]');
 let plan = [], activeTurn, selection;

 function framedButton(caption, appearance) {
  const button = createComponent('button', {appearance}).querySelector('button');
  button.textContent = caption;
  return button;
 }

 const {text: savedCaption, ...buttonAppearance} = getSavedAppearance('button');
 const submit = framedButton(assign, buttonAppearance);
 submit.type = 'submit';
 form.querySelector('.battle-plan-commands').append(submit);

 const slots = [...panel.querySelectorAll('.battle-plan-position')].map((position, index) => {
  const turn = PLAN_TURNS[index];
  const button = framedButton('', {variant:'border-005'});
  button.classList.add('battle-plan-slot');
  button.dataset.planTurn = turn;
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-labelledby', `battle-plan-turn-${turn} battle-plan-action-${turn}`);
  button.innerHTML = `<span class="battle-plan-action" id="battle-plan-action-${turn}"></span>`;
  position.append(button);
  return button;
 });

 function mountChoice(name, caption, values) {
  const host = form.querySelector(`[data-plan-control="${name}"]`);
  const list = createComponent('choice').firstElementChild;
  list.removeAttribute('data-k-i18n-label');
  list.setAttribute('aria-label', caption);
  const sample = list.firstElementChild;
  list.replaceChildren(...values.map(([value, text]) => {
   const button = sample.cloneNode(true);
   button.dataset.planValue = value;
   button.lastElementChild.removeAttribute('data-i18n');
   button.lastElementChild.textContent = text;
   button.firstElementChild.setAttribute('aria-hidden', 'true');
   return button;
  }));
  host.append(list);
  return {host, control:toolkit.get(list)};
 }

 const trigger = mountChoice('trigger', label('Условие применения', 'Trigger'), [
  ['always', always], ['loss', label('С проверкой потерь', 'Check army losses')],
 ]);
 const threshold = mountChoice('threshold', label('Потери исходного состава', 'Losses among starting units'),
  thresholds.map(loss => [loss, `${loss}%`]));
 threshold.host.firstElementChild.setAttribute('aria-describedby', 'battle-plan-loss-hint');
 const category = mountChoice('kind', label('Тип действия', 'Action type'), [
  ['stratagem', label('Стратагемы', 'Stratagems')], ['edict', label('Эдикты', 'Edicts')],
 ]);

 function refresh(next) {
  plan = next;
  for (const button of slots) {
   const entry = plan.find(action => action.turn === Number(button.dataset.planTurn));
   const content = button.querySelector('.battle-plan-action');
   button.dataset.planKind = entry?.kind ?? '';
   if (!entry) {
    content.innerHTML = `<span class="k-stepper-button battle-plan-add" aria-hidden="true">+</span><span>${assign}</span>`;
    continue;
   }
   const action = PLAN_ACTIONS[entry.kind].get(entry.id);
   const when = entry.lossPercent ? label(`от ${entry.lossPercent}% потерь`, `${entry.lossPercent}% losses or more`) : always;
   content.innerHTML = `${art(action)}<span><strong>${escapeHtml(action.name[locale])}</strong><small>${kindLabel[entry.kind]} · ${when}</small></span>`;
  }
 }

 function paintSelection() {
  const id = selection?.kind === choices.dataset.planKind ? selection.id : null;
  for (const button of choices.querySelectorAll('[data-plan-action]')) {
   button.setAttribute('aria-pressed', String(button.dataset.planAction === id));
  }
  submit.disabled = !id;
 }

 function showActions() {
  const kind = kinds[category.control.getValue()];
  choices.dataset.planKind = kind;
  choices.replaceChildren(...[...PLAN_ACTIONS[kind]].map(([id, action]) => {
   const used = plan.find(entry => entry.kind === kind && entry.id === id && entry.turn !== activeTurn);
   const button = framedButton('', {variant:'none'});
   button.classList.add('battle-plan-choice');
   button.dataset.planAction = id;
   button.disabled = Boolean(used);
   button.innerHTML = `${art(action)}<span class="battle-plan-choice-copy">
    <strong>${escapeHtml(action.name[locale])}</strong>
    <small>${used ? label(`Назначено на ${used.turn}-й ход`, `Assigned to turn ${used.turn}`) : escapeHtml(action.description[locale])}</small>
   </span><span class="battle-plan-choice-mark" aria-hidden="true"></span>`;
   return button;
  }));
  paintSelection();
 }

 function updateTrigger() {
  lossField.hidden = trigger.control.getValue() === 0;
 }

 for (const button of slots) button.addEventListener('click', () => {
  activeTurn = Number(button.dataset.planTurn);
  const entry = plan.find(action => action.turn === activeTurn);
  selection = entry;
  form.querySelector('h2').textContent = turnLabel(activeTurn);
  trigger.control.setValue(entry?.lossPercent ? 1 : 0);
  threshold.control.setValue(entry?.lossPercent ? thresholds.indexOf(entry.lossPercent) : 0);
  category.control.setValue(entry?.kind === 'edict' ? 1 : 0);
  remove.hidden = !entry;
  error.hidden = true;
  updateTrigger();
  showActions();
  dialog.showModal();
  trigger.host.querySelector('[aria-checked="true"]').focus();
 });

 trigger.host.addEventListener('k-change', updateTrigger);
 category.host.addEventListener('k-change', () => {
  if (choices.dataset.planKind !== kinds[category.control.getValue()]) showActions();
 });
 choices.addEventListener('click', event => {
  const button = event.target.closest('[data-plan-action]');
  if (!button || button.disabled) return;
  selection = {kind:choices.dataset.planKind, id:button.dataset.planAction};
  paintSelection();
 });

 function apply(entry) {
  const next = plan.filter(action => action.turn !== activeTurn);
  if (entry) next.push(entry);
  const message = onChange(next);
  if (!message) dialog.close();
  else { error.textContent = message; error.hidden = false; }
 }

 form.addEventListener('submit', event => {
  event.preventDefault();
  if (submit.disabled) return;
  apply({
   turn:activeTurn, kind:selection.kind, id:selection.id,
   lossPercent:lossField.hidden ? 0 : thresholds[threshold.control.getValue()],
  });
 });
 remove.addEventListener('click', () => apply(null));
 for (const button of form.querySelectorAll('[data-plan-close]')) button.addEventListener('click', () => dialog.close());
 dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
 dialog.addEventListener('keydown', event => event.stopPropagation());
 return {refresh};
}
