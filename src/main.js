import { createApp } from 'vue'
import { trackGlow } from './motion.js'
import './style.css'

document.addEventListener('pointermove',trackGlow,{capture:true, passive:true})

if (window.trafficWidget) document.documentElement.classList.add('desktop-traffic')
const entry = window.trafficWidget ? import('./DesktopTraffic.vue') : import('./App.vue')
entry.then(({default:App})=>createApp(App).mount('#app'))
