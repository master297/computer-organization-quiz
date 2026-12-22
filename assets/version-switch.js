/* 组原刷题 · 版本选择。保留两版原有数据，由网址指定版本。 */
(function () {
  'use strict';
  const KEY='coa_quiz_version',K1='coa_mobile_quiz_v1',K2='coa_mobile_quiz_v2';
  const get=(k,f)=>{try{const v=localStorage.getItem(k);return v==null?f:JSON.parse(v)}catch(_){return f}};
  const set=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch(_){return false}};
  let oldMask=null;
  function finish(focus=true){oldMask?.remove();oldMask=null;if(focus)document.getElementById('bankSwitch')?.focus();}
  window.QUIZ_OPEN_VERSION_DIALOG=function(current){
    finish(false);if(current!=='v1'&&current!=='v2')return;let next=current;
    const mask=document.createElement('div');mask.className='bank-dialog-mask';mask.id='bankDialogMask';
    const panel=document.createElement('section');panel.className='bank-dialog';panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-labelledby','bankDialogTitle');
    const h=document.createElement('h2');h.id='bankDialogTitle';h.textContent='选择题库版本';
    const note=document.createElement('p');note.textContent='两套题的作答、错题及继续刷题记录分别保存。切换后将回到首页。';
    const choices=document.createElement('div');choices.className='bank-choice';
    const apply=document.createElement('button');apply.type='button';apply.id='bankApply';apply.className='version-confirm';
    function paint(focus){
      choices.replaceChildren();
      for(const [id,label,info,detail] of [['v2','新版题库','85 题 · 2026 复习题','选择 35 · 填空 17 · 判断 17 · 计算 4 · 简答 8 · 设计 4'],['v1','旧版题库','259 题 · 保留原内容和解析','选择 123 · 填空 50 · 判断 60 · 计算 8 · 简答 10 · 设计 8']]){
        const button=document.createElement('button');button.type='button';button.className='version-choice';button.dataset.version=id;button.setAttribute('aria-pressed',String(next===id));
        const strong=document.createElement('strong');strong.textContent=label;
        if(current===id){const here=document.createElement('small');here.textContent='当前版本';strong.append(here);}
        const details=document.createElement('span');details.textContent=info+'\n'+detail;button.append(strong,details);
        button.addEventListener('click',()=>{next=id;paint(true);});choices.append(button);
      }
      apply.textContent=next===current?'保持当前版本':'切换到此版本';if(focus)choices.querySelector(`[data-version="${next}"]`)?.focus();
    }
    paint(false);
    apply.addEventListener('click',()=>{
      const target=next;finish(false);if(target===current)return;
      function storedData(key){try{return localStorage.getItem(key)===null?null:JSON.parse(localStorage.getItem(key)||'null')}catch(_){return undefined}}
      const a=storedData(K1),b=storedData(K2);if(a===undefined||b===undefined)return alert('本机进度无法读取，未修改。');
      if(a!==null&&(!a||(a.records!==undefined&&(typeof a.records!=='object'||Array.isArray(a.records)))))return alert('旧版本机记录无法识别，未修改。');if(b!==null&&(!b||(b.records!==undefined&&(typeof b.records!=='object'||Array.isArray(b.records)))))return alert('新版本机记录无法识别，未修改。');
      if(!set(KEY,target))return alert('无法保存版本选择，请检查浏览器存储权限。');
      if(target==='v2'){if(!b||b.version!=='v2')set(K2,{version:'v2',records:b?.records&&typeof b.records==='object'?b.records:{},session:null});}
      else if(a===null||!a.records)set(K1,{records:a?.records||{},session:null});
      const destination=target==='v1'?'./v1.html':'./v2.html';window.location.assign(new URL(destination,document.baseURI).href);
    });
    const cancel=document.createElement('button');cancel.type='button';cancel.className='version-cancel';cancel.textContent='取消';cancel.addEventListener('click',()=>finish(true));
    panel.append(h,note,choices,apply,cancel);mask.append(panel);document.body.append(mask);oldMask=mask;
    mask.addEventListener('click',e=>{if(e.target===mask)finish(true)});
    mask.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();finish(true);}else if(e.key==='Tab'){const list=[...mask.querySelectorAll('button')],i=list.indexOf(document.activeElement);if(i<0||(e.shiftKey&&i===0)||(!e.shiftKey&&i===list.length-1)){e.preventDefault();list[i<0?0:(i+(e.shiftKey?-1:1)+list.length)%list.length].focus();}}});
    choices.querySelector('.version-choice[aria-pressed="true"]')?.focus();
  };
})();
