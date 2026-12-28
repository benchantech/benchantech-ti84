#ifndef STORYTELLER_KERNEL_H
#define STORYTELLER_KERNEL_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define STORYTELLER_KERNEL_CONTRACT_VERSION UINT16_C(2)
#define STORYTELLER_STATE_SCHEMA_VERSION UINT16_C(1)
#define STORYTELLER_PACK_SCHEMA_VERSION UINT16_C(2)
#define STORYTELLER_MAX_VISIBLE_CHOICES UINT8_C(9)

typedef uint16_t storyteller_scene_id_t;
typedef uint16_t storyteller_choice_id_t;

typedef enum storyteller_result {
    STORYTELLER_OK = 0,
    STORYTELLER_ERR_NULL = 1,
    STORYTELLER_ERR_VERSION = 2,
    STORYTELLER_ERR_PACK = 3,
    STORYTELLER_ERR_STATE = 4,
    STORYTELLER_ERR_CHOICE = 5,
    STORYTELLER_ERR_REFERENCE = 6,
    STORYTELLER_ERR_ADVANCE = 7
} storyteller_result_t;

typedef struct storyteller_choice_def {
    storyteller_choice_id_t id;
    storyteller_scene_id_t next_scene_id;
    uint64_t require_all_facts;
    uint64_t require_any_facts;
    uint64_t forbid_any_facts;
    uint64_t set_facts;
    uint64_t clear_facts;
    int16_t relationship_delta;
} storyteller_choice_def_t;

typedef struct storyteller_scene_def {
    storyteller_scene_id_t id;
    uint16_t first_choice_index;
    uint8_t choice_count;
    uint8_t terminal;
    storyteller_scene_id_t next_scene_id;
} storyteller_scene_def_t;

typedef struct storyteller_pack {
    uint16_t schema_version;
    uint16_t kernel_contract_version;
    uint32_t pack_version;
    uint64_t pack_id;
    storyteller_scene_id_t start_scene_id;
    const storyteller_scene_def_t *scenes;
    uint16_t scene_count;
    const storyteller_choice_def_t *choices;
    uint16_t choice_count;
} storyteller_pack_t;

typedef struct storyteller_state {
    uint16_t schema_version;
    uint16_t kernel_contract_version;
    uint32_t pack_version;
    uint64_t pack_id;
    storyteller_scene_id_t current_scene_id;
    uint8_t terminal;
    uint8_t reserved0;
    uint64_t facts;
    int16_t relationship;
    uint16_t accepted_choice_count;
} storyteller_state_t;

storyteller_result_t storyteller_validate_pack(const storyteller_pack_t *pack);
storyteller_result_t storyteller_state_init(
    const storyteller_pack_t *pack,
    storyteller_state_t *out_state);
storyteller_result_t storyteller_validate_state(
    const storyteller_pack_t *pack,
    const storyteller_state_t *state);
storyteller_result_t storyteller_visible_choice_count(
    const storyteller_pack_t *pack,
    const storyteller_state_t *state,
    uint8_t *out_count);
storyteller_result_t storyteller_visible_choice_id(
    const storyteller_pack_t *pack,
    const storyteller_state_t *state,
    uint8_t visible_choice_number,
    storyteller_choice_id_t *out_choice_id);
storyteller_result_t storyteller_choice_is_legal(
    const storyteller_pack_t *pack,
    const storyteller_state_t *state,
    uint8_t visible_choice_number,
    int *out_legal);
storyteller_result_t storyteller_apply_choice(
    const storyteller_pack_t *pack,
    storyteller_state_t *state,
    uint8_t visible_choice_number);
storyteller_result_t storyteller_advance(
    const storyteller_pack_t *pack,
    storyteller_state_t *state);
uint64_t storyteller_state_hash64(const storyteller_state_t *state);
const char *storyteller_result_name(storyteller_result_t result);

#ifdef __cplusplus
}
#endif

#endif
