/* Match chart labels to the locally hosted site typeface. */
(() => {
 if(!window.Chart)return;
 Chart.defaults.font.family='"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
 if(document.fonts){
  Promise.all([document.fonts.load('400 14px "Pretendard Variable"'),document.fonts.load('500 16px "Pretendard Variable"')]).then(()=>{
   Object.values(Chart.instances||{}).forEach(chart=>{if(chart.canvas?.isConnected)chart.update('none');});
  }).catch(()=>{});
 }
})();
