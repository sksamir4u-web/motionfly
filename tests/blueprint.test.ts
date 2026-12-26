import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Blueprint,bestStyle,mapped} from '../src/shared/blueprint.ts';
import {ScenePlanSchema} from '../src/shared/sceneSchema.ts';
export const sample=Blueprint.parse({
meta:{style_name:'Indigo',detected_topic:'Finance',overall_mood:'educational',suggested_trigger_words:['बचत','budget','bachat']},
visual_colors:{background_hex:'#100b32',background_gradient:['#100b32','#253674'],primary_accent_hex:'#50fdd8',secondary_accent_hex:'#8866ff',text_color_hex:'#ffffff',highlight_word_hex:'#22ff99'},
typography:{font_style_category:'bold sans',font_weight:'800',text_case:'original',caption_position:'lower-third',words_per_caption_chunk:4,shadow_or_outline_style:'shadow',active_word_highlight_style:'pill'},
background_design:{style_type:'grid',lighting_mood:'cool',particle_or_glow_effects:'glow',contrast_level:'medium'},
motion_and_pacing:{pace:'fast',avg_scene_duration_sec:2,entry_animation:'bounce',camera_motion:'push-in',transition_type:'wipe'},
character_and_objects:{visual_element_style:'geometric cards',recommended_asset_tags:['money'],layout_rules:{horizontal_margin_pct:10,bottom_margin_pct:20}},
audio_direction:{recommended_bgm_mood:'warm',bgm_volume_level:.09,sfx_intensity:'medium',sfx_cue_types:['pop']},
director_legacy_map:{topic:'banking',trigger_word:'बचत',pace:'fast',object:'auto',entry:-1,stage:1,background:'#100b32',accent:'#50fdd8'}
});
test('strict blueprint and safe plan fallback',()=>{
 assert.equal(Blueprint.safeParse({...sample,code:'x'}).success,false);
 assert.equal(ScenePlanSchema.shape.blueprint.parse({meta:null}),undefined);
 assert.equal(mapped(sample).bg,'#100b32');
});
test('Hindi, Hinglish and English matches with unrelated fallback',()=>{
 const r=[{id:'a',blueprint:sample}];
 for(const w of ['बचत।','Bachat','Budget'])assert.equal(bestStyle(r,'general',w)?.id,'a');
 assert.equal(bestStyle(r,'general','budgetary'),undefined);
});
