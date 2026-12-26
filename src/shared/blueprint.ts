import {z} from 'zod';
const color=z.string().regex(/^#[0-9a-fA-F]{6}$/);
const word=z.string().trim().min(1).max(48);
const topic=z.enum(['all','cinema','business','banking','education','product','motivation','technology','health','travel','food','general']);
const pace=z.enum(['slow','medium','fast']);
const object=z.enum(['auto','ledger','payment','share','phone','growth','pages','workout','rail','weather','lens','coffee','clockwork','letter','target','sound','home','plane','cart','study','security']);
const cue=z.enum(['tick','whoosh','pop','click','bass_impact','rise','chime']);
export const Blueprint=z.strictObject({
 meta:z.strictObject({style_name:word,detected_topic:word,suggested_trigger_words:z.array(word).min(1).max(16),overall_mood:word}),
 visual_colors:z.strictObject({background_hex:color,background_gradient:z.array(color).min(2).max(3),primary_accent_hex:color,secondary_accent_hex:color,text_color_hex:color,highlight_word_hex:color}),
 typography:z.strictObject({font_style_category:z.enum(['bold sans','modern rounded','cinematic serif','mono']),font_weight:z.enum(['600','700','800','900']),text_case:z.enum(['original','uppercase','lowercase']),caption_position:z.enum(['center','lower-third','top']),words_per_caption_chunk:z.number().int().min(1).max(8),shadow_or_outline_style:z.enum(['shadow','outline','none']),active_word_highlight_style:z.enum(['pill','underline','color','none'])}),
 background_design:z.strictObject({style_type:z.enum(['solid dark','glossy gradient','grid','abstract glow','blurred texture','light minimal']),lighting_mood:word,particle_or_glow_effects:z.enum(['particles','glow','none']),contrast_level:z.enum(['low','medium','high'])}),
 motion_and_pacing:z.strictObject({pace,avg_scene_duration_sec:z.number().min(.6).max(8),entry_animation:z.enum(['slide','bounce','zoom','fade','orbit']),camera_motion:z.enum(['push-in','pan','static','subtle shake']),transition_type:z.enum(['cut','wipe','fade','slide'])}),
 character_and_objects:z.strictObject({visual_element_style:z.enum(['none','flat 2D icons','sticker cutouts','geometric cards','glowing frames','human-presenter framing','3D-like showcase']),recommended_asset_tags:z.array(word).max(12),layout_rules:z.strictObject({horizontal_margin_pct:z.number().min(7).max(20),bottom_margin_pct:z.number().min(15).max(27)})}),
 audio_direction:z.strictObject({recommended_bgm_mood:z.enum(['focus','warm','upbeat']),bgm_volume_level:z.number().min(0).max(.2),sfx_intensity:z.enum(['low','medium','high']),sfx_cue_types:z.array(cue).max(5)}),
 director_legacy_map:z.strictObject({topic,trigger_word:z.string().max(40),pace,object,entry:z.number().int().min(-1).max(11),stage:z.number().int().min(-1).max(9),background:color,accent:color})
});
export type Style=z.infer<typeof Blueprint>;
export function mapped(b:Style){
 const m=b.director_legacy_map;
 return {keyword:m.trigger_word.trim().toLowerCase(),topic:m.topic,object:m.object,entry:m.entry,stage:m.stage,pace:b.motion_and_pacing.pace,bg:b.visual_colors.background_hex,accent:b.visual_colors.primary_accent_hex};
}
export function scoreStyle(b:Style,topic:string,line:string){
 const norm=(s:string)=>s.normalize().toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim();
 const hay=' '+norm(line)+' ';
 const hit=(x:string)=>!!norm(x)&&hay.includes(' '+norm(x)+' ');
 const m=b.director_legacy_map;
 const matches=[...new Set(b.meta.suggested_trigger_words.map(norm))].filter(hit).length;
 return (hit(m.trigger_word)?100:0)+matches*8+(hit(b.meta.detected_topic)?5:0)+(topic!=='general'&&m.topic===topic?4:0);
}
export function bestStyle(rows:{id:string,blueprint:Style}[],topic:string,line:string){
 return rows.map(row=>({...row,score:scoreStyle(row.blueprint,topic,line)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id))[0];
}
