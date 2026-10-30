/** Standalone scrollbar values; min/max describe the available scroll offset. */
export function normalizeScroll(options = {}) {
 const finite=(value,fallback)=>Number.isFinite(Number(value)) ? Number(value) : fallback;
 const min=finite(options.min,0),max=Math.max(min,finite(options.max,100));
 return {orientation:options.orientation==='vertical'?'vertical':'horizontal',min,max,
  value:Math.max(min,Math.min(max,finite(options.value,min))),
  visibleRatio:Math.max(0,Math.min(1,finite(options.visibleRatio,.25)))};
}
