const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);

// WebSocket server
const wss = new WebSocketServer({ server });

// Store connected executors
const executors = new Set();

app.use(express.static(path.join(__dirname, 'public')));

wss.on('connection', (ws) => {
    // Assign a unique ID to this connection
    const id = Math.random().toString(36).substring(2, 15);
    let executorName = `Unknown-${id}`;
    
    // Store in a map for easy lookup
    executors.add(ws);
    
    console.log(`[WS] New connection: ${id}`);

    // Send welcome message with ID
    ws.send(JSON.stringify({
        type: 'hello',
        id: id,
        message: 'Connected to Delta Bridge'
    }));

    ws.on('message', (raw) => {
        let data;
        try {
            data = JSON.parse(raw);
        } catch (e) {
            console.error('[WS] Invalid JSON received');
            return;
        }

        // Handle different message types
        if (data.type === 'register') {
            executorName = data.name || executorName;
            console.log(`[WS] Executor registered: ${executorName}`);
            // Broadcast that a new executor is online
            broadcast({ type: 'executor_online', id: id, name: executorName }, ws);
        } 
        else if (data.type === 'output') {
            // This is output from the executor (print, warn, error)
            broadcast({ type: 'executor_output', id: id, name: executorName, payload: data.payload, level: data.level }, ws);
        }
        else if (data.type === 'status') {
            // Heartbeat
            console.log(`[WS] Heartbeat from ${executorName}`);
        }
    });

    ws.on('close', () => {
        console.log(`[WS] Connection closed: ${id}`);
        executors.delete(ws);
        broadcast({ type: 'executor_offline', id: id, name: executorName }, ws);
    });

    ws.on('error', (err) => {
        console.error(`[WS] Error on ${id}:`, err);
    });
});

// Helper to broadcast to all connected clients (browser and executors)
function broadcast(data, exclude = null) {
    const json = JSON.stringify(data);
    for (const client of executors) {
        if (client !== exclude && client.readyState === 1) {
            client.send(json);
        }
    }
}

// API Endpoint to send code to a specific executor or all executors
app.post('/api/execute', express.json(), (req, res) => {
    const { code, targetId } = req.body;
    
    if (!code) {
        return res.status(400).json({ error: 'Code is required' });
    }

    let sentCount = 0;
    for (const client of executors) {
        // If targetId is specified, only send to that executor
        // Otherwise, send to all
        if (!targetId || client._id === targetId) {
            client.send(JSON.stringify({
                type: 'execute',
                code: code
            }));
            sentCount++;
        }
    }

    res.json({ success: true, sentCount });
});

// API Endpoint to get list of connected executors
app.get('/api/executors', (req, res) => {
    const list = [];
    for (const client of executors) {
        if (client._registeredName) {
            list.push({
                id: client._id,
                name: client._registeredName
            });
        }
    }
    res.json(list);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Delta Bridge running on port ${PORT}`);
});