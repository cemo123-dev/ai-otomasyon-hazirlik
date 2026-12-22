import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { usePremium } from '@/hooks/usePremium';
import { supabase } from '@/lib/supabase';
import type { Match } from '@/lib/types';
import { colors } from '@/theme';
import { ReportAiButton } from '../ai/ReportAi';

export function ResultReview({ match:m, onPro }: {match:Match; onPro:()=>void}) {
  const { isPremium, loading, isTestUser, purchasesEnabled, statusUnknown, refresh } = usePremium();
  const [checking,setChecking]=useState(false);
  const [run,start]=useState(0);
  const [answer,setAnswer]=useState('');
  const [error,setError]=useState('');
  const [locked,setLocked]=useState(false);
  const h=m.home_score, a=m.away_score;
  const eligible=m.backup_source==='verified'||m.backup_source==='openliga';
  const id=m.fixture_id;
  useEffect(()=>{
    const client=supabase;
    if(!client||!run||!isPremium||!eligible) return;
    const controller=new AbortController();
    let handle:ReturnType<typeof setTimeout> | undefined;
    let polling=false;
    const limit=setTimeout(()=>{
      controller.abort();
      clearTimeout(handle);
      setError('İstek zaman aşımına uğradı. Biraz sonra tekrar dene.');
    },108000);
    async function request(){
      try {
        const {data,error}=await client!.rpc(polling?'read_result_review':'request_result_review',{p_fixture_id:id,p_home:h,p_away:a}).abortSignal(controller.signal);
        if(controller.signal.aborted) return;
        if(error) throw error;
        if(data?.status==='pending') { polling=true; handle=setTimeout(request,4000); return; }
        if(['limit','exhausted','unavailable','paywall'].includes(data?.status)) setLocked(true);
        if(data?.status==='cooldown') {
          const seconds=Math.max(1,Math.min(100,Number(data.retry_after)||100));
          setLocked(true);
          setError('Yeni deneme için '+seconds+' saniye bekleyin.');
          handle=setTimeout(()=>{setLocked(false);setError('Yeniden deneyebilirsin.');},seconds*1000);
          clearTimeout(limit);
          return;
        }
        if(data?.status==='done' && typeof data.review==='string') setAnswer(data.review);
        else setError(data?.status==='exhausted'?'Bu sonuç için deneme sınırına ulaşıldı.':data?.status==='limit'?'Günlük yorum kotası doldu.':data?.status==='unavailable'?
          'Sonuç değişmiş olabilir. Listeyi yenile.':data?.status==='paywall'?'Pro aboneliğini kontrol et.':'Yorum hazırlanamadı. Biraz sonra tekrar dene.');
      } catch {
        if(!controller.signal.aborted) setError('Yorum servisine ulaşılamadı. Biraz sonra tekrar dene.');
      }
      clearTimeout(limit);
    }
    void request();
    return ()=>{ controller.abort(); clearTimeout(handle); clearTimeout(limit); };
  },[run,isPremium,eligible,id,h,a]);
  if(h==null||a==null) return null;
  const winner=h>a?m.home_team:m.away_team;
  const margin=Math.abs(h-a);
  return <View style={s.panel}>
    <Text style={s.title}>Maç sonu · {h} – {a}</Text>
    <Text style={s.body}>{margin===0?(h===0?'İki takım da gol bulamadı.':'İki takım da gol attı ve maç berabere bitti.'):
      winner+' '+margin+' farkla kazandı.'+(!h||!a?' Galibiyeti gol yemeden aldı.':'')}</Text>
    {eligible ? <>
      <Text style={s.caption}>AI, son skordan hareketle bir sonraki maç için taktik öneri sunar. Maç içi olaylar ve şut istatistikleri bu kayıtta yok.</Text>
      {answer && isPremium ? <>
        <Text style={s.title}>AI · Sonraki maça bakış</Text>
        <Text style={s.body}>{answer}</Text>
        <ReportAiButton fixtureId={id} surface="analysis" itemRef="result_review" subject="Maç sonu önerisi" />
      </> : loading || checking ? <Text style={s.caption}>Üyelik kontrol ediliyor…</Text> : statusUnknown ?
        <Pressable accessibilityRole="button" style={s.action} onPress={()=>{
          setChecking(true);
          void refresh().catch(()=>{}).finally(()=>setChecking(false));
        }}>
          <Text style={s.title}>Üyelik doğrulanamadı. Tekrar kontrol et</Text>
        </Pressable> : !isPremium ? <>
        <Text style={s.caption}>AI önerisi Pro üyeliğine dahildir.</Text>
        <Pressable accessibilityRole="button" style={s.action} onPress={onPro}>
          <Text style={s.title}>{purchasesEnabled ? 'Pro seçeneklerini gör' : isTestUser ? 'Test üyeliğini yönet' : 'Pro yakında · Bilgi al'}</Text>
        </Pressable>
      </> : locked ? null :
        <Pressable accessibilityRole="button" disabled={!!run&&!error} style={s.action}
          onPress={()=>{setError('');start(n=>n+1);}}>
          <Text style={s.title}>{error?'Tekrar dene':run?'Öneri hazırlanıyor…':'AI taktik önerisini aç'}</Text>
        </Pressable>}
      {!!error && <Text accessibilityRole="alert" style={s.caption}>{error}</Text>}
    </>:<Text style={s.caption}>Bu sonuç henüz doğrulanmış maç arşivinde yok. Ayrıntılı taktik raporu için maç istatistikleri gerekiyor.</Text>}
  </View>;
}
const s=StyleSheet.create({
  panel:{gap:10,padding:14,borderRadius:12,backgroundColor:colors.surfaceAlt},
  title:{fontSize:16,fontWeight:'700',color:colors.live},
  body:{fontSize:16,lineHeight:23,color:colors.text},
  caption:{fontSize:14,lineHeight:20,color:colors.textDim},
  action:{minHeight:48,justifyContent:'center'},
});
