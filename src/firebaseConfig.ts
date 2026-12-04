// Firebase web app "ViRLE-Dashboard" in project virle-vr-database.
// Not a secret: it only names the project. Access is controlled by the
// Realtime Database rules (virle/.read) and Authentication's authorized domains.
export const firebaseConfig = {
  apiKey: 'AIzaSyC5OBbOKK3FjyX9GnTk9mZCej6C0_j3UCA',
  authDomain: 'virle-vr-database.firebaseapp.com',
  databaseURL: 'https://virle-vr-database-default-rtdb.firebaseio.com',
  projectId: 'virle-vr-database',
  storageBucket: 'virle-vr-database.firebasestorage.app',
  messagingSenderId: '798402635051',
  appId: '1:798402635051:web:84427cd098197c393c116e',
} as const;
