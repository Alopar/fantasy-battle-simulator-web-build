/**
 * Срез спрайта на полосы.
 * Четыре края — рамка, она всегда остаётся в пикселях спрайта.
 * x и y — дополнительные разрезы внутри рамки, в пикселях спрайта.
 * xHold / yHold — по одной цифре на внутреннюю полосу: 0 тянется, 1 держится.
 * Обычные девять кусков — это края без x/y. border-image их и рисует.
 * Больше полос border-image не умеет, их рисует холст.
 */

export const MAX_CUTS = 24;

function clamp(value, min, max) {
	return Math.min(max, Math.max(min, value));
}

function cleanEdge(value) {
	const number = Math.round(Number(value));
	if (!Number.isFinite(number) || number <= 0) return 0;
	return number;
}

function cleanCuts(list) {
	if (!Array.isArray(list)) return [];
	const numbers = [];
	for (const value of list) {
		const number = Math.round(Number(value));
		if (!Number.isFinite(number) || number < 1 || number > 8192) continue;
		numbers.push(number);
	}
	numbers.sort((a, b) => a - b);
	const cuts = [];
	for (const number of numbers) {
		if (cuts.length && number <= cuts[cuts.length - 1]) continue;
		cuts.push(number);
		if (cuts.length === MAX_CUTS) break;
	}
	return cuts;
}

function cleanHold(list, count) {
	const hold = [];
	for (let index = 0; index < count; index += 1) {
		const value = Array.isArray(list) ? list[index] : 0;
		hold.push(value === 1 || value === true ? 1 : 0);
	}
	return hold;
}

/** @param {object} value */
export function normalizeBorder(value) {
	const source = value && typeof value === 'object' ? value : {};
	const x = cleanCuts(source.x);
	const y = cleanCuts(source.y);
	return {
		top: cleanEdge(source.top),
		right: cleanEdge(source.right),
		bottom: cleanEdge(source.bottom),
		left: cleanEdge(source.left),
		x,
		y,
		xHold: cleanHold(source.xHold, x.length + 1),
		yHold: cleanHold(source.yHold, y.length + 1),
	};
}

/** В файл не пишем пустые разрезы и полосы, которые все тянутся. */
export function serializeBorder(border) {
	const out = {
		top: border.top,
		right: border.right,
		bottom: border.bottom,
		left: border.left,
	};
	if (border.x.length) out.x = border.x.slice();
	if (border.y.length) out.y = border.y.slice();
	if (border.xHold.some((flag) => flag === 1)) out.xHold = border.xHold.slice();
	if (border.yHold.some((flag) => flag === 1)) out.yHold = border.yHold.slice();
	return out;
}

export function hasExtra(border) {
	if (!border) return false;
	const x = Array.isArray(border.x) ? border.x.length : 0;
	const y = Array.isArray(border.y) ? border.y.length : 0;
	const xHold = Array.isArray(border.xHold) && border.xHold.some((flag) => flag === 1 || flag === true);
	const yHold = Array.isArray(border.yHold) && border.yHold.some((flag) => flag === 1 || flag === true);
	return x > 0 || y > 0 || xHold || yHold;
}

function regionIndex(cuts, pos) {
	let index = 0;
	while (index < cuts.length && cuts[index] <= pos) index += 1;
	return index;
}

function trimCuts(cuts, hold, start, end) {
	const flags = Array.isArray(hold) ? hold : [];
	if (end - start < 2) {
		const every = flags.length > 0 && flags.every((flag) => flag === 1);
		return { cuts: [], hold: [every ? 1 : 0] };
	}
	const inside = cuts.filter((cut) => cut > start && cut < end);
	const first = regionIndex(cuts, start);
	const nextFlags = [];
	for (let index = 0; index < inside.length + 1; index += 1) {
		const source = Math.min(Math.max(0, flags.length - 1), first + index);
		nextFlags.push(flags[source] === 1 ? 1 : 0);
	}
	const room = end - start - 1;
	const kept = inside.slice(0, Math.max(0, room));
	const keptFlags = nextFlags.slice(0, kept.length + 1);
	while (keptFlags.length < kept.length + 1) keptFlags.push(0);
	for (let index = 0; index < kept.length; index += 1) {
		const min = start + 1 + index;
		const max = end - 1 - (kept.length - 1 - index);
		kept[index] = clamp(kept[index], min, max);
	}
	return { cuts: kept, hold: keptFlags };
}

function trimAxis(border, axis, size) {
	const length = Math.max(0, Math.round(Number(size) || 0));
	const holdKey = axis === 'x' ? 'xHold' : 'yHold';
	if (!length) {
		border[axis] = [];
		border[holdKey] = [0];
		return;
	}
	const start = clamp(axis === 'x' ? border.left : border.top, 0, length);
	const endInset = clamp(axis === 'x' ? border.right : border.bottom, 0, length - start);
	const end = length - endInset;
	const next = trimCuts(border[axis], border[holdKey], start, end);
	border[axis] = next.cuts;
	border[holdKey] = next.hold;
}

/** Сдвигает лишние разрезы внутрь рамки, когда край наехал на них. */
export function containBorder(border, width, height) {
	if (!border) return;
	trimAxis(border, 'x', width);
	trimAxis(border, 'y', height);
}

/**
 * Полосы вдоль оси. hold — полоса остаётся в пикселях спрайта.
 * @returns {{start:number, size:number, hold:boolean}[]}
 */
export function axisParts(border, axis, size) {
	const length = Math.max(0, Math.round(Number(size) || 0));
	const start = clamp(axis === 'x' ? border.left : border.top, 0, length);
	const endInset = clamp(axis === 'x' ? border.right : border.bottom, 0, length - start);
	const end = length - endInset;
	const cuts = (axis === 'x' ? border.x : border.y).filter((cut) => cut > start && cut < end);
	const flags = axis === 'x' ? border.xHold : border.yHold;
	const points = [start, ...cuts, end];
	const parts = [];
	if (start > 0) parts.push({ start: 0, size: start, hold: true });
	for (let index = 0; index < points.length - 1; index += 1) {
		const from = points[index];
		const to = points[index + 1];
		if (to <= from) continue;
		parts.push({ start: from, size: to - from, hold: flags?.[index] === 1 });
	}
	if (end < length) parts.push({ start: end, size: length - end, hold: true });
	return parts;
}

function allocate(weights, dest) {
	const total = weights.reduce((sum, weight) => sum + weight, 0);
	if (dest <= 0 || total <= 0) return weights.map(() => 0);
	const exact = weights.map((weight) => (weight * dest) / total);
	const sizes = exact.map((value) => Math.floor(value));
	let left = dest - sizes.reduce((sum, value) => sum + value, 0);
	const order = exact
		.map((value, index) => ({ index, frac: value - Math.floor(value), weight: weights[index] }))
		.filter((item) => item.weight > 0)
		.sort((a, b) => b.frac - a.frac || a.index - b.index);
	for (const item of order) {
		if (left <= 0) break;
		sizes[item.index] += 1;
		left -= 1;
	}
	return sizes;
}

export function partSizes(parts, dest) {
	const width = Math.max(0, Math.round(dest));
	if (!parts.length || width === 0) return parts.map(() => 0);
	const holdSum = parts.reduce((sum, part) => sum + (part.hold ? part.size : 0), 0);
	const flexSum = parts.reduce((sum, part) => sum + (part.hold ? 0 : part.size), 0);
	if (flexSum === 0 || holdSum >= width) {
		const weights = flexSum === 0
			? parts.map((part) => part.size)
			: parts.map((part) => (part.hold ? part.size : 0));
		return allocate(weights, width);
	}
	const flex = allocate(parts.map((part) => (part.hold ? 0 : part.size)), width - holdSum);
	return parts.map((part, index) => (part.hold ? part.size : flex[index]));
}

function drawSlice(ctx, image, border, destW, destH) {
	const sourceW = image.naturalWidth || image.width;
	const sourceH = image.naturalHeight || image.height;
	if (!sourceW || !sourceH || destW < 1 || destH < 1) return;
	const fitted = normalizeBorder(border);
	containBorder(fitted, sourceW, sourceH);
	const cols = axisParts(fitted, 'x', sourceW);
	const rows = axisParts(fitted, 'y', sourceH);
	const colW = partSizes(cols, destW);
	const rowH = partSizes(rows, destH);
	let y = 0;
	for (let row = 0; row < rows.length; row += 1) {
		let x = 0;
		const dh = rowH[row];
		for (let col = 0; col < cols.length; col += 1) {
			const dw = colW[col];
			if (dw > 0 && dh > 0) {
				ctx.drawImage(
					image,
					cols[col].start,
					rows[row].start,
					cols[col].size,
					rows[row].size,
					x,
					y,
					dw,
					dh,
				);
			}
			x += dw;
		}
		y += dh;
	}
}

/** Рисует срез в холст. Размер — рамка элемента в css-пикселях. */
export function paintCanvas(canvas, image, border, width, height) {
	const cssW = Math.round(width);
	const cssH = Math.round(height);
	if (cssW < 1 || cssH < 1) return;
	const dpr = window.devicePixelRatio || 1;
	const bitmapW = Math.max(1, Math.round(cssW * dpr));
	const bitmapH = Math.max(1, Math.round(cssH * dpr));
	if (canvas.width !== bitmapW || canvas.height !== bitmapH) {
		canvas.width = bitmapW;
		canvas.height = bitmapH;
	}
	const ctx = canvas.getContext('2d');
	if (!ctx) return;
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	ctx.imageSmoothingEnabled = true;
	ctx.clearRect(0, 0, cssW, cssH);
	drawSlice(ctx, image, border, cssW, cssH);
}
