import {defineConfig} from 'vite';
export default defineConfig({server:{proxy:{'/api':'http://127.0.0.1:31951','/socket.io':{target:'http://127.0.0.1:31951',ws:true}}},resolve:{dedupe:['react','react-dom','socket.io-client']}});
