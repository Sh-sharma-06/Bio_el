# Thermal Dynamics dashboard

The overview renders each server temperature on its corresponding cabinet in the photographic rack scene. Workload transfers appear as arrows. The shared clock supports 0.5×, 1× and 2× speed. Cooling efficiency is the modelled fraction of excess heat dissipated in the most recent tick and is unavailable at ambient temperature.

Use Node 22.12+ or Node 24 and the Python 3.14 environment described in [API.md](../API.md). From the repository root, run the backend:

```sh
python -m pip install -e ".[test]"
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

In a second terminal:

```sh
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173. Vite proxies the HTTP and WebSocket paths to port 8000. Start advances the shared clock. Settings are staged until **Apply and reset**. The initial backend configuration uses the recommended scheduler and stress workload. Opening the dashboard preserves an existing run.

The graph retains the latest 100 observed rounds. Duplicate snapshots count once. After joining mid-run or missing rounds the transfer counter reads **Observed total**. The comparison view initially averages valid archived cells equally and supports selecting a single cell. The recommended policy identifier and caveat copy come from the API archive.

## Checks

```sh
npm run build
npm test
npx playwright install chromium
npm run test:e2e
```

The smoke test starts isolated Uvicorn and Vite processes on ports 8013 and 5183, starts the clock, observes round 10, and checks the comparison panel. An existing Chromium or Chrome installation can be selected through the PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH environment variable. Keep the backend virtual environment active in this terminal.

In Task Queue, enter a task name, load, duration in simulation rounds and optional details. Queue as many tasks as needed, then start the clock or step through assignments. Live Simulation shows the latest placement, the five candidate readings, and the predicted and observed temperatures.

## Hardware tab

The **Hardware** tab (`frontend/src/hardware/HardwareTab.jsx` and `frontend/src/hardware/hardware.css`) renders a simulated hardware-in-the-loop (HIL) circuit driven read-only by the live `/ws/state` stream and `/sim/config` (temperatures come from the software simulator, not physical sensors). It visualizes an ESP32 DevKit, a dynamic WS2812 LED ring sized to `servers.length` with animated executed/blocked transfer arrows, an SSD1306 OLED status readout, a ≥ 65 °C overheat buzzer alarm, read-only Guard toggle and `T` potentiometer indicators, and Easy/Hard task buttons wired to `POST /sim/tasks` alongside `Start`/`Pause`/`Step`, plus a wiring table, algorithm summary, and bill of materials.
