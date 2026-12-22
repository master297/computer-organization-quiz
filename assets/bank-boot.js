/* Apply bank programs once page structure is complete, independent of deferred scheduling. */
(function(){'use strict';
function run(){for(const boot of window.__bankBootQueue||[]){boot();}window.__bankBootQueue=[];}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run,{once:true});else run();
})();
