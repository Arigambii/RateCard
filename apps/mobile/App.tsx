import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, StatusBar } from 'react-native';
import { PRODUCT, checkHealth } from '@platform/contracts';
export default function App() {
  const [status,setStatus]=useState('Not checked'); const [busy,setBusy]=useState(false);
  async function testConnection() {
    setBusy(true); setStatus('Checking…');
    try { const result=await checkHealth(process.env.EXPO_PUBLIC_API_URL || (Platform.OS==='android'?'http://10.0.2.2:4000':'http://127.0.0.1:4000')); setStatus(`Connected · API v${result.version}`); }
    catch { setStatus('Unable to reach API. Check the server and API URL.'); }
    finally { setBusy(false); }
  }
  return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><StatusBar barStyle="dark-content"/><Text style={styles.brand}>{PRODUCT.name}</Text><Text style={styles.eyebrow}>SPRINT 0 / {Platform.OS.toUpperCase()}</Text><Text style={styles.title}>Make your next connection.</Text><Text style={styles.description}>{PRODUCT.tagline}</Text><View style={styles.panel}><Text style={styles.eyebrow}>ENGINEERING FOUNDATION</Text><Text style={styles.heading}>Shared backend</Text><Text accessibilityLiveRegion="polite" style={styles.status}>{status}</Text><Pressable accessibilityRole="button" disabled={busy} onPress={testConnection} style={[styles.button,busy&&{opacity:.6}]}><Text style={styles.buttonText}>{busy?'Checking…':'Test API connection'}</Text></Pressable></View><Text style={styles.foot}>Development build · {PRODUCT.version} · No account or portfolio data yet.</Text></ScrollView>;
}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#f6f5ef'},content:{padding:24,paddingTop:80,paddingBottom:50},brand:{fontSize:19,fontWeight:'700',color:'#18241e',marginBottom:45},eyebrow:{fontSize:11,letterSpacing:1.5,fontWeight:'700',color:'#435b4c'},title:{fontSize:52,lineHeight:55,letterSpacing:-2.5,color:'#18241e',marginVertical:20},description:{fontSize:20,lineHeight:28,color:'#435b4c'},panel:{marginTop:36,borderColor:'#d3d8d0',borderWidth:1,borderRadius:16,padding:22,backgroundColor:'#fff'},heading:{fontSize:24,fontWeight:'600',marginVertical:12,color:'#18241e'},status:{fontSize:16,color:'#435b4c',marginBottom:16},button:{backgroundColor:'#183e2e',padding:15,borderRadius:8,alignItems:'center'},buttonText:{color:'#fff',fontWeight:'600',fontSize:16},foot:{fontSize:13,color:'#526258',marginTop:20,lineHeight:19}});
