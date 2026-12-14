import { initializeApp } from "firebase/app";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  getFirestore
} from "firebase/firestore";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyDdOW3-INeDWRm0XKDGtn7pji_fXV2wQS0",
  authDomain: "search-omura-fire-corps.firebaseapp.com",
  projectId: "search-omura-fire-corps",
  storageBucket: "search-omura-fire-corps.firebasestorage.app",
  messagingSenderId: "94083214990",
  appId: "1:94083214990:web:5c11174b047392724c23df",
  measurementId: "G-YJ68FZ38L0"
};

const app = initializeApp(firebaseConfig);
console.log("APP_START: Mountain Search Firebase Initialized");

let dbInstance;
try {
  // オフライン・衛星接続環境でも直近データを保持できるよう IndexedDB 永続キャッシュを有効化
  dbInstance = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  });
} catch (e) {
  console.warn("Firestore永続キャッシュの初期化にフォールバックします:", e);
  dbInstance = getFirestore(app);
}

export const db = dbInstance;
export const auth = getAuth(app);
