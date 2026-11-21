/**
 * Стартовый экран перед подбором битвы: звёздное небо, «Начать» и «Настройки».
 */

import { bindLocale } from '../i18n/index.js';
import { createStarfield } from './starfield.js';
import { mountToolkit, createComponent } from './toolkit/index.js';
import { bindFullscreen } from './fullscreen.js';
import { openSettings } from './settings.js';

/**
 * @param {HTMLElement} container
 * @param {{onStart: () => void}} options
 * @returns {{dispose: () => void}}
 */
export function createStartScreen(container, options) {
	const { onStart } = options;
	const root = document.createElement('section');
	root.className = 'start k-toolkit';
	root.innerHTML = `
		<canvas class="start-stars" aria-hidden="true"></canvas>
		<div class="start-content">
			<div class="start-sigil" aria-hidden="true">◇</div>
			<h1 class="start-title">Fantasy Battle<span>Simulator</span></h1>
			<div class="start-divider" aria-hidden="true"><span>◇</span></div>
			<div class="start-actions">
				<button type="button" class="k-btn start-begin" data-k-id="button" data-k-variant="border-016" data-i18n="start.begin"></button>
				<button type="button" class="k-btn start-settings" data-k-id="button" data-k-variant="border-016" data-i18n="start.settings"></button>
			</div>
		</div>
		<div data-fullscreen-slot></div>
		<p class="start-fullscreen-error" data-fullscreen-error role="status" hidden></p>`;
	const fullscreenFragment = createComponent('icon-button');
	fullscreenFragment.querySelector('button').classList.add('start-fullscreen');
	root.querySelector('[data-fullscreen-slot]').replaceWith(fullscreenFragment);
	container.appendChild(root);
	const toolkit = mountToolkit(root);
	const stars = createStarfield(root.querySelector('.start-stars'));

	const begin = root.querySelector('.start-begin');
	const settingsButton = root.querySelector('.start-settings');
	/** @type {{dispose: () => void} | null} */
	let settings = null;

	const fullscreen = bindFullscreen(root.querySelector('.start-fullscreen'), {
		errorElement: root.querySelector('[data-fullscreen-error]'),
	});
	const unsubscribe = bindLocale(root, fullscreen.refresh);

	const onBegin = () => onStart();
	const onSettings = () => {
		if (settings) return;
		settings = openSettings({
			onClose: () => {
				settings = null;
			},
		});
	};

	begin.addEventListener('click', onBegin);
	settingsButton.addEventListener('click', onSettings);

	return {
		dispose() {
			settings?.dispose();
			settings = null;
			unsubscribe();
			fullscreen.dispose();
			toolkit.dispose();
			stars.dispose();
			begin.removeEventListener('click', onBegin);
			settingsButton.removeEventListener('click', onSettings);
			root.remove();
		},
	};
}
