import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { 
  Search, Moon, Sun, Heart, WifiOff, ChevronLeft, 
  PlayCircle, Utensils, Globe, Info, AlertTriangle 
} from 'lucide-react';

// ------------------------------------------------------------------
// DATABASE: IndexedDB setup for offline favorites
// ------------------------------------------------------------------
const DB_NAME = 'recipes-pwa-db';
const STORE_NAME = 'favorites';
const DB_VERSION = 1;

const initDB = () => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'idMeal' });
      }
    };
  });
};

const idb = {
  async get(id) {
    const db = await initDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  },
  async set(item) {
    const db = await initDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const request = store.put(item);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  },
  async remove(id) {
    const db = await initDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  },
  async getAll() {
    const db = await initDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
};

// ------------------------------------------------------------------
// API LAYER: Smart client that tries Proxy -> falls back to Direct API
// ------------------------------------------------------------------
const MEALDB_API_BASE = 'https://www.themealdb.com/api/json/v1/1';

const apiClient = {
  async fetch(endpoint, directUrlEquivalent) {
    try {
      // 1. Attempt to use local Express proxy (as requested by constraints)
      const res = await fetch(`/api${endpoint}`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) throw new Error('Proxy failed');
      return await res.json();
    } catch (e) {
      // 2. Fallback to direct API so the immersive canvas preview works perfectly
      console.warn(`Proxy not found for /api${endpoint}. Falling back to direct API...`);
      const fallbackRes = await fetch(`${MEALDB_API_BASE}${directUrlEquivalent}`);
      if (!fallbackRes.ok) throw new Error('Network response was not ok');
      return await fallbackRes.json();
    }
  },
  search: (query) => apiClient.fetch(`/search?s=${query}`, `/search.php?s=${query}`),
  getCategories: () => apiClient.fetch(`/categories`, `/categories.php`),
  filterByCategory: (cat) => apiClient.fetch(`/filter?c=${cat}`, `/filter.php?c=${cat}`),
  getMealDetails: (id) => apiClient.fetch(`/meal/${id}`, `/lookup.php?i=${id}`)
};

// Custom Hook for Data Fetching with loading/error states
function useDataQuery(queryFn, deps = []) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let isMounted = true;
    setLoading(true);
    setError(null);

    queryFn()
      .then(res => {
        if (isMounted) {
          setData(res);
          setLoading(false);
        }
      })
      .catch(err => {
        if (isMounted) {
          setError(err.message);
          setLoading(false);
        }
      });

    return () => { isMounted = false; };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps

  return { data, loading, error };
}

// ------------------------------------------------------------------
// PWA: Service Worker & Manifest Injection (For single-file environment)
// ------------------------------------------------------------------
const injectPWA = () => {
  if (typeof window === 'undefined') return;

  // 1. Inject Manifest
  if (!document.querySelector('link[rel="manifest"]')) {
    const manifest = {
      name: "Recipes PWA",
      short_name: "Recipes",
      description: "Find and save your favorite recipes offline.",
      start_url: "/",
      display: "standalone",
      background_color: "#ffffff",
      theme_color: "#f97316",
      icons: [{
        src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23f97316'%3E%3Cpath d='M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm4.77-7.5l-1.2 1.05C15.93 3.96 17 5.86 17 8v14h2.5v-9h2.24l-2.02-9.45c-.24-1.12-1.22-1.93-2.37-1.93h-1.58z'/%3E%3C/svg%3E",
        sizes: "192x192 512x512",
        type: "image/svg+xml",
        purpose: "any maskable"
      }]
    };
    const blob = new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' });
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = URL.createObjectURL(blob);
    document.head.appendChild(link);
  }

  // 2. Mock SW Registration (using Blob for self-containment)
  if ('serviceWorker' in navigator) {
    const swCode = `
      const CACHE_NAME = 'recipes-pwa-v1';
      const DYNAMIC_CACHE = 'recipes-dynamic-v1';
      
      self.addEventListener('install', event => {
        self.skipWaiting();
      });

      self.addEventListener('activate', event => {
        event.waitUntil(
          caches.keys().then(keys => Promise.all(
            keys.filter(key => key !== CACHE_NAME && key !== DYNAMIC_CACHE)
                .map(key => caches.delete(key))
          ))
        );
      });

      self.addEventListener('fetch', event => {
        const url = new URL(event.request.url);
        // Api Caching Strategy: Stale-While-Revalidate for images, Network-first for JSON
        if (url.pathname.includes('/images/') || url.hostname.includes('themealdb.com')) {
          if (event.request.headers.get('accept').includes('image')) {
            event.respondWith(
              caches.match(event.request).then(cached => {
                const fetched = fetch(event.request).then(res => {
                  const clone = res.clone();
                  caches.open(DYNAMIC_CACHE).then(cache => cache.put(event.request, clone));
                  return res;
                }).catch(() => {});
                return cached || fetched || new Response('Offline Image Fallback', {status: 503});
              })
            );
          } else {
             event.respondWith(
               fetch(event.request)
                .then(res => {
                  const clone = res.clone();
                  caches.open(DYNAMIC_CACHE).then(c => c.put(event.request, clone));
                  return res;
                })
                .catch(() => caches.match(event.request))
             );
          }
        }
      });
    `;
    try {
      const blob = new Blob([swCode], { type: 'application/javascript' });
      const swUrl = URL.createObjectURL(blob);
      navigator.serviceWorker.register(swUrl).catch(e => console.log('SW setup skipped in env', e));
    } catch(e) {}
  }
};

// ------------------------------------------------------------------
// UI COMPONENTS (shadcn/ui style with Tailwind)
// ------------------------------------------------------------------
const Button = ({ children, variant = 'default', size = 'default', className = '', ...props }) => {
  const baseStyles = "inline-flex items-center justify-center rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:pointer-events-none ring-offset-background";
  const variants = {
    default: "bg-orange-600 text-white hover:bg-orange-700",
    outline: "border border-input hover:bg-accent hover:text-accent-foreground",
    ghost: "hover:bg-accent hover:text-accent-foreground",
    secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
  };
  const sizes = {
    default: "h-10 py-2 px-4",
    sm: "h-9 px-3 rounded-md",
    lg: "h-11 px-8 rounded-md",
    icon: "h-10 w-10",
  };
  return (
    <button className={`${baseStyles} ${variants[variant]} ${sizes[size]} ${className}`} {...props}>
      {children}
    </button>
  );
};

const Input = ({ className = '', ...props }) => (
  <input
    className={`flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-orange-500 disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    {...props}
  />
);

const Skeleton = ({ className = '' }) => (
  <div className={`animate-pulse rounded-md bg-muted ${className}`} />
);

const Badge = ({ children, className = '' }) => (
  <div className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 ${className}`}>
    {children}
  </div>
);

// Custom Toast notification system
const useToast = () => {
  const [toast, setToast] = useState(null);
  const showToast = useCallback((message, type = 'default') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  }, []);
  return { toast, showToast };
};

// ------------------------------------------------------------------
// VIEWS
// ------------------------------------------------------------------

const RecipeCard = ({ meal, onClick, isFavorite, onToggleFavorite }) => (
  <div 
    className="group relative overflow-hidden rounded-xl border bg-card text-card-foreground shadow transition-all hover:shadow-md cursor-pointer flex flex-col"
    onClick={() => onClick(meal.idMeal)}
  >
    <div className="aspect-[4/3] w-full overflow-hidden relative">
      <img 
        src={meal.strMealThumb + '/preview'} 
        alt={`Image of ${meal.strMeal}`} 
        className="object-cover w-full h-full transition-transform group-hover:scale-105"
        loading="lazy"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
    </div>
    <div className="p-4 flex-1 flex flex-col">
      <div className="flex justify-between items-start gap-2">
        <h3 className="font-semibold leading-tight line-clamp-2 text-lg">{meal.strMeal}</h3>
        <button 
          onClick={(e) => { e.stopPropagation(); onToggleFavorite(meal); }}
          className="p-1.5 rounded-full hover:bg-orange-100 dark:hover:bg-orange-900/30 text-muted-foreground hover:text-orange-600 transition-colors shrink-0"
          aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
        >
          <Heart className={`w-5 h-5 ${isFavorite ? 'fill-orange-600 text-orange-600' : ''}`} />
        </button>
      </div>
      <div className="mt-auto pt-3 flex gap-2">
        {meal.strCategory && <Badge className="bg-orange-100 text-orange-800 border-none dark:bg-orange-900/30 dark:text-orange-300">{meal.strCategory}</Badge>}
        {meal.strArea && <Badge className="bg-slate-100 text-slate-800 border-none dark:bg-slate-800 dark:text-slate-300">{meal.strArea}</Badge>}
      </div>
    </div>
  </div>
);

const HomeView = ({ navigate, showToast, isOffline }) => {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('');
  const [favorites, setFavorites] = useState(new Set());

  // Load favorites for UI state
  useEffect(() => {
    idb.getAll().then(items => setFavorites(new Set(items.map(i => i.idMeal))));
  }, []);

  const toggleFavorite = async (meal) => {
    const isFav = favorites.has(meal.idMeal);
    if (isFav) {
      await idb.remove(meal.idMeal);
      setFavorites(prev => { const n = new Set(prev); n.delete(meal.idMeal); return n; });
      showToast('Removed from favorites');
    } else {
      await idb.set(meal);
      setFavorites(prev => { const n = new Set(prev); n.add(meal.idMeal); return n; });
      showToast('Added to offline favorites');
    }
  };

  const { data: categoriesData } = useDataQuery(apiClient.getCategories);
  
  // Decide what to fetch based on state
  const fetchData = useCallback(() => {
    if (activeCategory) return apiClient.filterByCategory(activeCategory);
    return apiClient.search(query);
  }, [query, activeCategory]);

  const { data: mealsData, loading, error } = useDataQuery(fetchData, [fetchData]);

  return (
    <div className="space-y-6">
      {/* Search & Categories */}
      <section className="space-y-4">
        <div className="relative max-w-xl mx-auto">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
          <Input 
            type="search" 
            placeholder="Search recipes..." 
            className="pl-10 h-12 text-base rounded-full shadow-sm bg-background border-slate-200 dark:border-slate-800"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (e.target.value) setActiveCategory(''); // clear category when searching
            }}
          />
        </div>

        {/* Categories Carousel */}
        <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide -mx-4 px-4 sm:mx-0 sm:px-0">
          <Button 
            variant={!activeCategory && !query ? 'default' : 'secondary'} 
            size="sm" 
            className="rounded-full shrink-0"
            onClick={() => { setActiveCategory(''); setQuery(''); }}
          >
            All / Latest
          </Button>
          {categoriesData?.categories?.map(cat => (
            <Button 
              key={cat.idCategory}
              variant={activeCategory === cat.strCategory ? 'default' : 'secondary'} 
              size="sm" 
              className="rounded-full shrink-0 bg-secondary/50 backdrop-blur-sm"
              onClick={() => { setActiveCategory(cat.strCategory); setQuery(''); }}
            >
              {cat.strCategory}
            </Button>
          ))}
        </div>
      </section>

      {/* Results */}
      <section>
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {[...Array(8)].map((_, i) => (
              <div key={i} className="flex flex-col space-y-3">
                <Skeleton className="h-48 w-full rounded-xl" />
                <div className="space-y-2">
                  <Skeleton className="h-4 w-[250px]" />
                  <Skeleton className="h-4 w-[200px]" />
                </div>
              </div>
            ))}
          </div>
        ) : error || (!mealsData?.meals && !activeCategory) ? (
           <div className="text-center py-12 px-4 rounded-2xl border border-dashed">
            <AlertTriangle className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
            <h3 className="text-lg font-semibold">No recipes found</h3>
            <p className="text-muted-foreground text-sm max-w-sm mx-auto">Try a different search term or check your internet connection if you are offline.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {mealsData?.meals?.map(meal => (
              <RecipeCard 
                key={meal.idMeal} 
                meal={meal} 
                onClick={(id) => navigate('details', { id })}
                isFavorite={favorites.has(meal.idMeal)}
                onToggleFavorite={toggleFavorite}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

const DetailsView = ({ id, navigate, showToast }) => {
  const { data, loading, error } = useDataQuery(() => apiClient.getMealDetails(id), [id]);
  const [isFavorite, setIsFavorite] = useState(false);

  useEffect(() => {
    idb.get(id).then(item => setIsFavorite(!!item));
  }, [id]);

  if (loading) return (
    <div className="max-w-4xl mx-auto space-y-6 animate-pulse">
      <Skeleton className="h-10 w-32" />
      <Skeleton className="h-[400px] w-full rounded-2xl" />
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );

  if (error || !data?.meals?.[0]) return (
    <div className="text-center py-12">
      <p className="text-muted-foreground">Unable to load recipe. You might be offline.</p>
      <Button onClick={() => navigate('home')} className="mt-4">Go Back</Button>
    </div>
  );

  const meal = data.meals[0];

  const toggleFavorite = async () => {
    if (isFavorite) {
      await idb.remove(meal.idMeal);
      setIsFavorite(false);
      showToast('Removed from favorites');
    } else {
      await idb.set(meal); // Save full detail object so it works offline perfectly!
      setIsFavorite(true);
      showToast('Available offline in favorites');
    }
  };

  // Extract ingredients
  const ingredients = [];
  for (let i = 1; i <= 20; i++) {
    if (meal[`strIngredient${i}`]) {
      ingredients.push({
        ingredient: meal[`strIngredient${i}`],
        measure: meal[`strMeasure${i}`]
      });
    }
  }

  return (
    <div className="max-w-4xl mx-auto pb-12">
      <Button variant="ghost" className="mb-6 -ml-4" onClick={() => navigate('home')}>
        <ChevronLeft className="w-4 h-4 mr-2" /> Back to Recipes
      </Button>

      <div className="flex flex-col md:flex-row gap-8">
        <div className="w-full md:w-1/2">
          <img 
            src={meal.strMealThumb} 
            alt={meal.strMeal} 
            className="w-full rounded-2xl shadow-lg object-cover aspect-[4/3]"
          />
        </div>
        
        <div className="w-full md:w-1/2 space-y-6">
          <div>
            <h1 className="text-3xl sm:text-4xl font-bold leading-tight mb-2">{meal.strMeal}</h1>
            <div className="flex flex-wrap gap-2 text-sm text-muted-foreground">
              <span className="flex items-center"><Globe className="w-4 h-4 mr-1" /> {meal.strArea}</span>
              <span className="flex items-center"><Utensils className="w-4 h-4 mr-1" /> {meal.strCategory}</span>
              {meal.strTags && (
                <span className="flex items-center"><Info className="w-4 h-4 mr-1" /> {meal.strTags.split(',').join(', ')}</span>
              )}
            </div>
          </div>

          <div className="flex gap-3">
            <Button onClick={toggleFavorite} variant={isFavorite ? "secondary" : "default"} className="flex-1 rounded-xl">
              <Heart className={`w-5 h-5 mr-2 ${isFavorite ? 'fill-current' : ''}`} />
              {isFavorite ? 'Saved to Favorites' : 'Save Recipe'}
            </Button>
            {meal.strYoutube && (
              <Button variant="outline" asChild className="rounded-xl flex-1 border-orange-200 hover:bg-orange-50 hover:text-orange-700 dark:border-orange-900/50 dark:hover:bg-orange-900/20">
                <a href={meal.strYoutube} target="_blank" rel="noreferrer">
                  <PlayCircle className="w-5 h-5 mr-2" /> Watch Video
                </a>
              </Button>
            )}
          </div>

          <div className="bg-secondary/30 rounded-2xl p-6">
            <h3 className="text-xl font-semibold mb-4">Ingredients</h3>
            <ul className="grid grid-cols-1 gap-2">
              {ingredients.map((item, i) => (
                <li key={i} className="flex justify-between border-b border-border/50 pb-2 last:border-0">
                  <span className="font-medium">{item.ingredient}</span>
                  <span className="text-muted-foreground">{item.measure}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="mt-12 space-y-4">
        <h3 className="text-2xl font-semibold">Instructions</h3>
        <div className="prose prose-orange dark:prose-invert max-w-none space-y-4 text-lg leading-relaxed opacity-90">
          {meal.strInstructions.split('\n').filter(p => p.trim()).map((paragraph, i) => (
            <p key={i}>{paragraph}</p>
          ))}
        </div>
      </div>
    </div>
  );
};

const FavoritesView = ({ navigate, showToast }) => {
  const [favorites, setFavorites] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadFavorites = useCallback(async () => {
    setLoading(true);
    const items = await idb.getAll();
    setFavorites(items);
    setLoading(false);
  }, []);

  useEffect(() => { loadFavorites(); }, [loadFavorites]);

  const removeFavorite = async (meal) => {
    await idb.remove(meal.idMeal);
    setFavorites(prev => prev.filter(f => f.idMeal !== meal.idMeal));
    showToast('Removed from favorites');
  };

  if (loading) return <div className="text-center py-10"><Skeleton className="w-12 h-12 rounded-full mx-auto animate-spin" /></div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">Saved Offline</h1>
        <Badge variant="outline">{favorites.length} recipes</Badge>
      </div>
      
      {favorites.length === 0 ? (
        <div className="text-center py-20 px-4 bg-secondary/20 rounded-3xl border border-dashed">
          <Heart className="w-16 h-16 text-muted-foreground mx-auto mb-4 opacity-50" />
          <h3 className="text-xl font-semibold mb-2">No favorites yet</h3>
          <p className="text-muted-foreground mb-6">Recipes you favorite will appear here and are available offline.</p>
          <Button onClick={() => navigate('home')}>Discover Recipes</Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {favorites.map(meal => (
            <RecipeCard 
              key={meal.idMeal} 
              meal={meal} 
              onClick={(id) => navigate('details', { id })}
              isFavorite={true}
              onToggleFavorite={removeFavorite}
            />
          ))}
        </div>
      )}
    </div>
  );
};

// ------------------------------------------------------------------
// MAIN APP ENTRY
// ------------------------------------------------------------------
export default function App() {
  const [currentView, setCurrentView] = useState({ name: 'home', params: {} });
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const { toast, showToast } = useToast();

  // Run once on mount
  useEffect(() => {
    injectPWA(); // Inject Manifest & SW
    
    // Theme setup
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      setIsDarkMode(true);
    }

    // Offline detection
    const handleOnline = () => { setIsOffline(false); showToast('Back online!', 'success'); };
    const handleOffline = () => { setIsOffline(true); showToast('You are offline. Showing cached data.', 'warning'); };
    
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [showToast]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    // Apply default Tailwind colors for our root
    root.style.backgroundColor = isDarkMode ? '#0f172a' : '#f8fafc';
    root.style.color = isDarkMode ? '#f1f5f9' : '#0f172a';
  }, [isDarkMode]);

  const navigate = (name, params = {}) => {
    setCurrentView({ name, params });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen font-sans selection:bg-orange-200 selection:text-orange-900 dark:selection:bg-orange-900 dark:selection:text-orange-100 pb-20">
      {/* Toast Notification */}
      {toast && (
        <div className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-6 py-3 rounded-full shadow-lg border backdrop-blur-md animate-in slide-in-from-bottom-5 transition-all
          ${toast.type === 'warning' ? 'bg-amber-100 text-amber-900 border-amber-200' : 
            'bg-card text-card-foreground border-border'}
        `}>
          <p className="font-medium text-sm flex items-center">
            {toast.type === 'warning' && <AlertTriangle className="w-4 h-4 mr-2" />}
            {toast.message}
          </p>
        </div>
      )}

      {/* Navbar */}
      <header className="sticky top-0 z-40 w-full border-b bg-background/80 backdrop-blur-xl transition-all">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between">
          <div 
            className="flex items-center gap-2 font-bold text-xl tracking-tight cursor-pointer"
            onClick={() => navigate('home')}
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-orange-500 to-red-500 flex items-center justify-center text-white shadow-sm">
              <Utensils className="w-4 h-4" />
            </div>
            <span className="hidden sm:inline-block">ReciPWA</span>
          </div>

          <div className="flex items-center gap-1 sm:gap-2">
            {isOffline && (
              <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/20 mr-2 flex items-center">
                <WifiOff className="w-3 h-3 mr-1" /> Offline
              </Badge>
            )}
            
            <Button variant="ghost" size="icon" onClick={() => navigate('home')} className={currentView.name === 'home' ? 'bg-secondary' : ''} aria-label="Home">
              <Search className="w-5 h-5" />
            </Button>
            
            <Button variant="ghost" size="icon" onClick={() => navigate('favorites')} className={currentView.name === 'favorites' ? 'text-orange-600 bg-orange-100 dark:bg-orange-900/30' : ''} aria-label="Favorites">
              <Heart className={`w-5 h-5 ${currentView.name === 'favorites' ? 'fill-current' : ''}`} />
            </Button>

            <Button variant="ghost" size="icon" onClick={() => setIsDarkMode(!isDarkMode)} aria-label="Toggle Theme">
              {isDarkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </Button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="container mx-auto px-4 py-8">
        {currentView.name === 'home' && <HomeView navigate={navigate} showToast={showToast} isOffline={isOffline} />}
        {currentView.name === 'details' && <DetailsView id={currentView.params.id} navigate={navigate} showToast={showToast} />}
        {currentView.name === 'favorites' && <FavoritesView navigate={navigate} showToast={showToast} />}
      </main>

      {/* Tailwind specific basic classes injected to ensure formatting in raw env */}
      <style dangerouslySetInnerHTML={{__html: `
        :root {
          --background: 0 0% 100%;
          --foreground: 222.2 84% 4.9%;
          --card: 0 0% 100%;
          --card-foreground: 222.2 84% 4.9%;
          --popover: 0 0% 100%;
          --popover-foreground: 222.2 84% 4.9%;
          --primary: 24.6 95% 53.1%;
          --primary-foreground: 210 40% 98%;
          --secondary: 210 40% 96.1%;
          --secondary-foreground: 222.2 47.4% 11.2%;
          --muted: 210 40% 96.1%;
          --muted-foreground: 215.4 16.3% 46.9%;
          --accent: 210 40% 96.1%;
          --accent-foreground: 222.2 47.4% 11.2%;
          --border: 214.3 31.8% 91.4%;
          --input: 214.3 31.8% 91.4%;
          --ring: 24.6 95% 53.1%;
          --radius: 0.75rem;
        }
        .dark {
          --background: 222.2 84% 4.9%;
          --foreground: 210 40% 98%;
          --card: 222.2 84% 4.9%;
          --card-foreground: 210 40% 98%;
          --popover: 222.2 84% 4.9%;
          --popover-foreground: 210 40% 98%;
          --primary: 24.6 95% 53.1%;
          --primary-foreground: 222.2 47.4% 11.2%;
          --secondary: 217.2 32.6% 17.5%;
          --secondary-foreground: 210 40% 98%;
          --muted: 217.2 32.6% 17.5%;
          --muted-foreground: 215 20.2% 65.1%;
          --accent: 217.2 32.6% 17.5%;
          --accent-foreground: 210 40% 98%;
          --border: 217.2 32.6% 17.5%;
          --input: 217.2 32.6% 17.5%;
          --ring: 24.6 95% 53.1%;
        }
        body { 
          background-color: hsl(var(--background)); 
          color: hsl(var(--foreground)); 
        }
        .bg-background { background-color: hsl(var(--background)); }
        .text-foreground { color: hsl(var(--foreground)); }
        .bg-card { background-color: hsl(var(--card)); }
        .text-card-foreground { color: hsl(var(--card-foreground)); }
        .bg-secondary { background-color: hsl(var(--secondary)); }
        .text-secondary-foreground { color: hsl(var(--secondary-foreground)); }
        .bg-muted { background-color: hsl(var(--muted)); }
        .text-muted-foreground { color: hsl(var(--muted-foreground)); }
        .border-border { border-color: hsl(var(--border)); }
        .border-input { border-color: hsl(var(--input)); }
        .scrollbar-hide::-webkit-scrollbar { display: none; }
        .scrollbar-hide { -ms-overflow-style: none; scrollbar-width: none; }
      `}} />
    </div>
  );
}