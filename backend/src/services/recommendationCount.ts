/** Deterministic request-count policy. No model calls and no new persisted mutable state. */
import {normalizeTitle} from './libraryExclusion';
export const DEFAULT_VECTOR_COUNT=3;
export const MAX_VECTOR_COUNT=10;
const words:Record<string,number>={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,twenty:20,hundred:100};
export function recommendationCount(message:string){
 const text=message.toLowerCase();
 const discussion=/\b(?:tell me|explain|describe|what|how|why)\b.*\b(?:more about|about (?:the|this|that)|(?:first|second|third|fourth|fifth) game)\b/.test(text);
 const quantities=[...text.matchAll(/\b(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|hundred)\s+(?:[a-z-]+\s+){0,5}(?:games?|recommendations?|titles?)\b/g)];
 const nounMatch=quantities.find(value=>{
   const prefix=text.slice(0,value.index),clause=prefix.split(/[.!?;\n]/).at(-1)??'';
   if(!clause.trim())return true;
   const positive=[...clause.matchAll(/\b(?:give|recommend|suggest|list|show|find|want|need|get|offer|pick)\b/g)].at(-1)?.index??-1;
   const inventory=[...clause.matchAll(/\b(?:have|own|played|finished|completed|bought)\b/g)].at(-1)?.index??-1;
   return positive>=0&&positive>inventory;
 });
 const bareMatch=/\b(?:give|recommend|suggest|list|show|find|want|need|get|offer|pick)\b(?:\s+(?:me|us|please|another|just|only|exactly)){0,3}\s+(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|hundred)\b(?=\s*(?:[.!?]|$)|\s+(?:more\b|additional\b|for\b|on\b))/.exec(text);
 const match=nounMatch??bareMatch;
 const requested=match?(words[match[1]]??Number(match[1])):DEFAULT_VECTOR_COUNT;
 return Object.freeze({count:discussion?0:Math.min(MAX_VECTOR_COUNT,requested),explicit:!!match,limited:!discussion&&requested>MAX_VECTOR_COUNT,
  additional:/\b(?:more|additional|other|new|different)\s+games?\b/.test(text),allowRepeat:/\b(?:repeat|same games|again|repetition)\b/.test(text)&&! /\b(?:no|not|don't|avoid)\s+(?:repeat|repetition)/.test(text)});
}
const titleKey=(title:string)=>normalizeTitle(title)||title.normalize('NFKC').toLowerCase().trim();
export function selectVectorCandidates<T extends {gameTitle:string;rankPosition?:number}>(candidates:readonly T[],message:string,previous:readonly string[]=[]):T[]{
 const policy=recommendationCount(message),blocked=new Set(policy.allowRepeat?[]:previous.map(titleKey)),seen=new Set<string>();
 return [...candidates].sort((a,b)=>(a.rankPosition??candidates.indexOf(a)+1)-(b.rankPosition??candidates.indexOf(b)+1)).filter(card=>{const title=titleKey(card.gameTitle);if(seen.has(title)||blocked.has(title))return false;seen.add(title);return true;}).slice(0,policy.count).map((card,index)=>({...card,rankPosition:index+1}));
}
export function recommendationCountNotice(reply:string,message:string,actualCount?:number):string{
 const policy=recommendationCount(message);
 const notice=policy.limited?'\nI can recommend up to 10 games at a time.':policy.explicit&&actualCount!==undefined&&actualCount>0&&actualCount<policy.count?`\nThis response includes ${actualCount} recommendations.`:'';
 return reply.length+notice.length<=12000 && Buffer.byteLength(reply+notice,'utf8')<=48000?reply+notice:reply;
}

export function recommendationCountInstruction(message:string):string {
 const policy=recommendationCount(message);
 return `\nRecommendation count for this request: ${policy.count}. For a recommendation request, aim for that many suitable distinct games, without inventing games to fill the count. For discussion, return no game cards. ${policy.limited?'Explain the maximum of 10 naturally.':''}`;
}
