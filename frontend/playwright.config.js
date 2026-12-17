import {defineConfig} from '@playwright/test'
export default defineConfig({
 testDir:'tests',testMatch:'**/*.spec.js',workers:1,timeout:45000,
 use:{baseURL:'http://127.0.0.1:5183',launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined}},
 webServer:[
 {command:'python -s -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8013',cwd:'..',url:'http://127.0.0.1:8013/sim/state',reuseExistingServer:false},
 {command:'npm run dev -- --host 127.0.0.1 --port 5183',env:{SIM_API_ORIGIN:'http://127.0.0.1:8013'},url:'http://127.0.0.1:5183',reuseExistingServer:false}]
})
