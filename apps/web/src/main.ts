import { createApp } from 'vue';
import App from './App.vue';
import ReviewPage from './ReviewPage.vue';
import 'element-plus/dist/index.css';
import './style.css';
import './palette.css';
import './element-theme.css';

createApp(window.location.pathname === '/review' ? ReviewPage : App).mount('#app');
