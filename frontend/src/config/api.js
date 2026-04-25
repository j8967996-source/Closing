// ★ 不要改這個檔案。Merge 回主系統時會被主系統版本覆蓋。
import axios from 'axios';

const API_BASE_URL = 'http://localhost:5000';

const apiClient = axios.create({
    baseURL: API_BASE_URL,
    headers: { 'Content-Type': 'application/json' },
});

export { apiClient, API_BASE_URL };
