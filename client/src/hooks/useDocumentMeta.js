import { useEffect } from 'react';

const SITE_URL = (import.meta.env.VITE_SITE_URL || 'https://askdb.app').replace(/\/+$/, '');

export const ROUTE_META = {
  landing: {
    title: 'AskDB — Talk to Your Database in Plain English',
    description:
      'AskDB converts natural language questions into validated SQL, executes read-only queries on PostgreSQL, MySQL, SQLite, and Supabase, and renders interactive charts.',
    keywords:
      'AI SQL generator, natural language to SQL, text to SQL, talk to your database, PostgreSQL AI assistant, MySQL AI query tool, SQLite natural language query, AskDB',
    robots: 'index, follow',
    canonical: `${SITE_URL}/`,
  },
  login: {
    title: 'Sign In — AskDB',
    description: 'Sign in to your AskDB workspace to query connected relational databases in plain English.',
    robots: 'noindex, nofollow',
    canonical: `${SITE_URL}/`,
  },
  signup: {
    title: 'Create Account — AskDB',
    description: 'Create an AskDB account to connect PostgreSQL, MySQL, SQLite, or Supabase databases.',
    robots: 'noindex, nofollow',
    canonical: `${SITE_URL}/`,
  },
  workspace: {
    title: 'Workspace — AskDB',
    description: 'Interactive AI database workspace for natural-language SQL queries, schema exploration, and visualizations.',
    robots: 'noindex, nofollow',
    canonical: `${SITE_URL}/`,
  },
};

function upsertMeta(selector, attrName, attrValue, content) {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

/**
 * Updates document title, description, robots, canonical, Open Graph, and Twitter Card tags per route.
 */
export function useDocumentMeta(routeKey) {
  useEffect(() => {
    const meta = ROUTE_META[routeKey] || ROUTE_META.landing;
    document.title = meta.title;

    upsertMeta('meta[name="description"]', 'name', 'description', meta.description);
    if (meta.keywords) {
      upsertMeta('meta[name="keywords"]', 'name', 'keywords', meta.keywords);
    }
    upsertMeta('meta[name="robots"]', 'name', 'robots', meta.robots);

    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', meta.canonical);

    upsertMeta('meta[property="og:title"]', 'property', 'og:title', meta.title);
    upsertMeta('meta[property="og:description"]', 'property', 'og:description', meta.description);
    upsertMeta('meta[property="og:url"]', 'property', 'og:url', meta.canonical);
    upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', meta.title);
    upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', meta.description);
  }, [routeKey]);
}

