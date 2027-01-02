import axios from 'axios';

// Drop-in classes live on AJ's own API service, separate from the main VITE_API_URL backend.
const baseURL = import.meta.env.VITE_CLASSES_API_URL
  ? import.meta.env.VITE_CLASSES_API_URL
  : import.meta.env.PROD
  ? 'https://api-production-1af1e4c2.up.railway.app/api'
  : 'http://localhost:5001/api';

const classesApi = axios.create({ baseURL });

export default classesApi;
