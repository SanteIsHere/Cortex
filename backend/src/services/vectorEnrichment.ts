/** Best-effort enrichment after validated generation. One budget, bounded metadata workers, serialized writes. */
import type {RecommendedGameCandidate} from './geminiService';
import type {HydrationDependencies, HydrationOptions, HydratedRecommendation} from './recommendationHydration';
import {sanitizeRawgMetadata, cachedGameId} from './chatRecommendation';
import {resolveRecommendedGame} from './recommendationEnrichment';
import {createVectorStageDeadline} from './vectorDeadline';
import {withVectorExecution} from './vectorExecution';
import {runVectorProvider, fenceVectorProvider} from './vectorProvider';
function baseDifficulty(title:string,options?:Pick<HydrationOptions,'preferredDifficulty'>,deps?:Pick<HydrationDependencies,'difficultyLabel'>):'Easy'|'Medium'|'Hard' {
 try {const label=deps?.difficultyLabel(title);if(label)return label;}catch{/* Optional lookup cannot discard a valid card. */}
 return options?.preferredDifficulty==='Easy'?'Easy':options?.preferredDifficulty==='Hard'?'Hard':'Medium';
}
export const VECTOR_ENRICHMENT_BUDGET_MS = 5000;
export const VECTOR_METADATA_CONCURRENCY = 2;
export function baseVectorCards(candidates: readonly RecommendedGameCandidate[], options?: Pick<HydrationOptions,'preferredDifficulty'|'effectiveFilter'>, dependencies?: Pick<HydrationDependencies,'difficultyLabel'>): HydratedRecommendation[] {
  return candidates.map((candidate,index)=>({recommendationId:null,rankPosition:candidate.rankPosition??index+1,internalGameId:null,rawgExternalId:null,apiSource:null,
    title:candidate.gameTitle,genre:candidate.gameGenre??undefined,rating:null,playtime:null,sessionLength:candidate.sessionLength||options?.effectiveFilter||'30 mins',
    platforms:[...(candidate.platforms??[])],matchRationale:candidate.matchRationale||'Recommended based on your preferences.',difficulty:baseDifficulty(candidate.gameTitle,options,dependencies)}));
}
export async function enrichVectorCards(candidates: readonly RecommendedGameCandidate[], options: Pick<HydrationOptions,'userId'|'preferredDifficulty'|'effectiveFilter'>,
 dependencies: HydrationDependencies, control: {onProgress?: (cards: HydratedRecommendation[]) => void; now?: () => number} = {}): Promise<HydratedRecommendation[]> {
  const cards=baseVectorCards(candidates,options,dependencies),deadline=createVectorStageDeadline(VECTOR_ENRICHMENT_BUDGET_MS,control.now);
  let closed=false;
  const notify=()=>{if(!closed)try{control.onProgress?.(structuredClone(cards));}catch{/* Optional metadata cannot invalidate a retained reply. */}};
  try {
    await withVectorExecution({processingDeadline:deadline},()=>runVectorProvider('metadata',async signal=>{
      const live=()=>{if(closed || signal.aborted)return false;try{fenceVectorProvider('metadata');return true;}catch{return false;}};
      let next=0;
      const worker=async()=>{
        while(live()){
          const index=next++;if(index>=candidates.length)return;
          try{
            const raw=await resolveRecommendedGame(candidates[index].gameTitle,dependencies.rawg);
            if(!live())return;
            const metadata=sanitizeRawgMetadata(raw);if(!metadata)continue;
            const card=cards[index];
            // Gemini title/rationale/session/rank remain authoritative; metadata supplies independently valid fields.
            card.rawgExternalId=metadata.externalId;card.apiSource=metadata.externalId?(raw?.api_source==='igdb'?'igdb':raw?.api_source==='rawg'||raw?.api_source==null?'rawg':null):null;
            if(!card.apiSource)card.rawgExternalId=null;
            card.description=metadata.description;card.genre=metadata.genre??card.genre;card.coverUrl=metadata.coverUrl;card.rating=metadata.rating;
            if(metadata.platforms.length)card.platforms=[...metadata.platforms];
            card.playtime=typeof raw?.playtime==='number'&&Number.isInteger(raw.playtime)&&raw.playtime>=0&&raw.playtime<=100000?raw.playtime:null;
            try{card.difficulty=dependencies.difficultyLabel(metadata.title??card.title)??(['Easy','Medium','Hard','Variable'].includes(String(raw?.difficulty))?raw!.difficulty as HydratedRecommendation['difficulty']:card.difficulty);}catch{/* Preserve the known/preference/Medium baseline when optional difficulty fails. */}
            notify();
          }catch{/* One failed lookup cannot discard validated content or other completed metadata. */}
        }
      };
      await Promise.all(Array.from({length:Math.min(VECTOR_METADATA_CONCURRENCY,candidates.length)},()=>worker()));
      const cache=new Map<string,number|null>(),history=new Map<string,number|null>();
      for(let index=0;index<cards.length&&live();index++){
        const card=cards[index],externalId=card.rawgExternalId,source=card.apiSource;if(!externalId || !source)continue;
        const key=source+':'+externalId;
        if(!cache.has(key)){
          cache.set(key,null); // Never repeat an uncertain optional upsert, even for a duplicate candidate.
          try{
            const id=await runVectorProvider('metadata', async writeSignal=>dependencies.cacheGame({id:externalId,api_source:source,name:card.title,metadataResolved:true,description_raw:card.description,
              cover_image_url:card.coverUrl,background_image:card.coverUrl,rawg_rating:card.rating??undefined,playtime:card.playtime??undefined,
              genres:card.genre?[{name:card.genre}]:[],platforms:card.platforms.map(name=>({platform:{name}}))},writeSignal),{timeoutMs:2000});
            if(!live())return;cache.set(key,cachedGameId.safeParse(id).success?id:null);
          }catch{/* Keep external metadata; never replay this write. */}
        }
        if(!live())return;card.internalGameId=cache.get(key)??null;notify();
        if(options.userId && card.internalGameId){
          const historyKey=key+':'+card.rankPosition;
          if(!history.has(historyKey)){
            history.set(historyKey,null);
            try{
              const id=await runVectorProvider('metadata', writeSignal=>dependencies.recordRecommendation(options.userId!,card.internalGameId!,card.rankPosition,card.matchRationale??'Recommended based on your preferences.',writeSignal),{timeoutMs:2000});
              if(!live())return;history.set(historyKey,typeof id==='number'&&Number.isInteger(id)&&id>0&&id<=2147483647?id:null);
            }catch{/* An uncertain optional history insert is not retried. */}
          }
          if(!live())return;card.recommendationId=history.get(historyKey)??null;notify();
        }
      }
    },{timeoutMs:VECTOR_ENRICHMENT_BUDGET_MS,now:control.now}));
  }catch{/* Budget exhaustion, disconnect and optional failures return the detached validated baseline/partial cards. */}
  finally{closed=true;}
  return structuredClone(cards);
}
