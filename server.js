require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');

const app = express();
const PORT = process.env.PORT || 3001;

// ------------------------------------------------------------------
// SECURE ENV CONFIGURATION
// ------------------------------------------------------------------
// Defaults to '1' for development per prompt constraints
const API_KEY = process.env.MEALDB_API_KEY || '1'; 
const API_BASE = process.env.MEALDB_API_BASE || 'https://www.themealdb.com/api/json/v1';

// ------------------------------------------------------------------
// MIDDLEWARE
// ------------------------------------------------------------------
app.use(helmet()); // Security headers
app.use(cors()); // Allow cross-origin requests from React
app.use(compression()); // Compress payloads
app.use(express.json());

// ------------------------------------------------------------------
// IN-MEMORY CACHE (TTL)
// ------------------------------------------------------------------
const cache = new Map();
const CACHE_TTL = 1000 * 60 * 60; // 1 Hour

// Helper for caching fetches
const fetchWithCache = async (url, cacheKey, res) => {
    if (cache.has(cacheKey)) {
        const { data, timestamp } = cache.get(cacheKey);
        if (Date.now() - timestamp < CACHE_TTL) {
            console.log(`[CACHE HIT] ${cacheKey}`);
            return res.json(data);
        }
    }

    try {
        console.log(`[FETCHING] ${url}`);
        const response = await fetch(url);
        if (!response.ok) throw new Error('API Error');
        const data = await response.json();
        
        cache.set(cacheKey, { data, timestamp: Date.now() });
        
        // Caching headers for client
        res.set('Cache-Control', 'public, max-age=3600');
        return res.json(data);
    } catch (error) {
        console.error(`[ERROR] ${url}`, error.message);
        return res.status(500).json({ error: 'Failed to fetch from MealDB' });
    }
};

// ------------------------------------------------------------------
// ROUTES
// ------------------------------------------------------------------

// 1. Search by name
app.get('/api/search', (req, res) => {
    const query = req.query.s || '';
    const url = `${API_BASE}/${API_KEY}/search.php?s=${encodeURIComponent(query)}`;
    fetchWithCache(url, `search:${query}`, res);
});

// 2. Lookup meal by ID
app.get('/api/meal/:id', (req, res) => {
    const id = req.params.id;
    const url = `${API_BASE}/${API_KEY}/lookup.php?i=${id}`;
    fetchWithCache(url, `meal:${id}`, res);
});

// 3. List categories
app.get('/api/categories', (req, res) => {
    const url = `${API_BASE}/${API_KEY}/categories.php`;
    fetchWithCache(url, `categories`, res);
});

// 4. Filter by category
app.get('/api/filter', (req, res) => {
    const category = req.query.c || '';
    const url = `${API_BASE}/${API_KEY}/filter.php?c=${encodeURIComponent(category)}`;
    fetchWithCache(url, `filter:${category}`, res);
});

// 5. Random Meal
app.get('/api/random', (req, res) => {
    // We intentionally don't cache random to ensure it's always random
    const url = `${API_BASE}/${API_KEY}/random.php`;
    fetch(url)
        .then(r => r.json())
        .then(data => res.json(data))
        .catch(err => res.status(500).json({ error: 'Failed to fetch random meal' }));
});

// Global Error Handler
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).send({ error: 'Something broke!' });
});

// ------------------------------------------------------------------
// SERVER START
// ------------------------------------------------------------------
app.listen(PORT, () => {
    console.log(`🚀 Recipe Proxy Server running on http://localhost:${PORT}`);
    console.log(`🔒 Hiding API Key operations securely.`);
});