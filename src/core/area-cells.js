/** Eight-neighbour BFS; seeded shuffle makes a partial outer ring unbiased. */
export function areaCells(origin, width, height, count, randomInt) {
 const cells=[origin], seen=new Set(cells);
 let frontier=cells.slice();
 while(cells.length<count && frontier.length) {
  const next=[];
  for(const cell of frontier) {
   const x=cell%width,y=Math.floor(cell/width);
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++) {
    const nx=x+dx,ny=y+dy,c=ny*width+nx;
    if(nx<0||nx>=width||ny<0||ny>=height||seen.has(c))continue;
    seen.add(c);next.push(c);
   }
  }
  for(let i=next.length-1;i>0;i--) {const j=randomInt(i+1);[next[i],next[j]]=[next[j],next[i]];}
  cells.push(...next.slice(0,count-cells.length));frontier=next;
 }
 return cells;
}
