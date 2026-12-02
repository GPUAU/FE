/* Keep collected data inside the existing workspace header and navigation. */
(() => {
 'use strict';
 VIEWS.push('data');
 PAGES.data={grp:'market',tools:false};
 PAGE_KEY.data='pCollectedData';
 SH.ko.pCollectedData='수집 데이터·품질';
 SH.ko.d_data='수집한 GPU 상품의 가격과 원본 출처를 확인하세요.';
 READABLE_PAGES.data=['시세 분석',SH.ko.pCollectedData,SH.ko.d_data];
 PORTAL_ROUTES.push(['data',SH.ko.pCollectedData,SH.ko.d_data,'database-check','전체 수집 원본 CSV 오퍼 가격 출처']);
 const root=document.createElement('section');
 root.id='v-data';root.className='view collected-page cp-page';root.hidden=true;
 document.getElementById('content').append(root);
 let pending;
 async function mount(){
  const response=await fetch('/static/public-data.html?v=all-model-evidence1202');
  if(!response.ok)throw new Error('수집 화면을 불러오지 못했습니다.');
  const doc=new DOMParser().parseFromString(await response.text(),'text/html');
  const main=doc.querySelector('main'),detail=doc.querySelector('#detail');
  if(!main||!detail)throw new Error('수집 화면 구성을 확인할 수 없습니다.');
  root.replaceChildren(...Array.from(main.childNodes).map(node=>document.importNode(node,true)),document.importNode(detail,true));
  root.querySelector('.cp-hero h1').innerHTML='수집 데이터 <em>· 품질</em>';
  root.querySelector('.cp-hero>p:last-child').textContent=SH.ko.d_data;
  root.querySelectorAll('a[href^="/#"]').forEach(a=>a.setAttribute('href',a.getAttribute('href').slice(1)));
  window.mountCollectedData(root);
 }
 RENDER.data=async()=>{
  marketPriceFrame(SH.ko.pCollectedData,SH.ko.d_data);
  if(!pending){
   root.innerHTML='<p role="status">수집 화면을 불러오는 중입니다.</p>';
   pending=mount().catch(error=>{
    pending=null;root.replaceChildren();
    const message=document.createElement('p');message.setAttribute('role','alert');message.textContent=error.message;
    const retry=document.createElement('button');retry.textContent='다시 시도';retry.onclick=()=>RENDER.data();
    root.append(message,retry);
   });
  }
  return pending;
 };
})();
