#include "storyteller_kernel.h"

#include <limits.h>
#include <string.h>

#define STORYTELLER_FNV64_OFFSET UINT64_C(14695981039346656037)
#define STORYTELLER_FNV64_PRIME UINT64_C(1099511628211)

static const storyteller_scene_def_t *find_scene(
    const storyteller_pack_t *pack,
    storyteller_scene_id_t id) {
    uint16_t i;
    if (pack == NULL || id == 0U) return NULL;
    for (i = 0U; i < pack->scene_count; ++i) {
        if (pack->scenes[i].id == id) return &pack->scenes[i];
    }
    return NULL;
}

static int scene_id_duplicate(const storyteller_pack_t *pack, uint16_t index) {
    uint16_t i;
    for (i = 0U; i < index; ++i) {
        if (pack->scenes[i].id == pack->scenes[index].id) return 1;
    }
    return 0;
}

static int choice_id_duplicate_in_scene(
    const storyteller_pack_t *pack,
    const storyteller_scene_def_t *scene,
    uint8_t local_index) {
    uint8_t i;
    const storyteller_choice_def_t *candidate =
        &pack->choices[(uint16_t)(scene->first_choice_index + local_index)];
    for (i = 0U; i < local_index; ++i) {
        const storyteller_choice_def_t *prior =
            &pack->choices[(uint16_t)(scene->first_choice_index + i)];
        if (prior->id == candidate->id) return 1;
    }
    return 0;
}

storyteller_result_t storyteller_validate_pack(const storyteller_pack_t *pack) {
    uint16_t scene_index;
    if (pack == NULL) return STORYTELLER_ERR_NULL;
    if (pack->schema_version != STORYTELLER_PACK_SCHEMA_VERSION ||
        pack->kernel_contract_version != STORYTELLER_KERNEL_CONTRACT_VERSION) {
        return STORYTELLER_ERR_VERSION;
    }
    if (pack->pack_id == UINT64_C(0) || pack->pack_version == UINT32_C(0) ||
        pack->start_scene_id == 0U || pack->scene_count == 0U ||
        pack->scenes == NULL || (pack->choice_count > 0U && pack->choices == NULL)) {
        return STORYTELLER_ERR_PACK;
    }
    if (find_scene(pack, pack->start_scene_id) == NULL) {
        return STORYTELLER_ERR_REFERENCE;
    }

    for (scene_index = 0U; scene_index < pack->scene_count; ++scene_index) {
        const storyteller_scene_def_t *scene = &pack->scenes[scene_index];
        uint32_t end_index;
        uint8_t local_index;
        if (scene->id == 0U || scene_id_duplicate(pack, scene_index)) {
            return STORYTELLER_ERR_PACK;
        }
        if (scene->choice_count > STORYTELLER_MAX_VISIBLE_CHOICES) {
            return STORYTELLER_ERR_PACK;
        }
        if (scene->terminal != 0U) {
            if (scene->terminal != 1U || scene->choice_count != 0U ||
                scene->next_scene_id != 0U) {
                return STORYTELLER_ERR_PACK;
            }
        } else if (scene->choice_count == 0U) {
            if (scene->next_scene_id == 0U ||
                find_scene(pack, scene->next_scene_id) == NULL) {
                return STORYTELLER_ERR_REFERENCE;
            }
        } else if (scene->next_scene_id != 0U) {
            return STORYTELLER_ERR_PACK;
        }

        end_index = (uint32_t)scene->first_choice_index + (uint32_t)scene->choice_count;
        if (end_index > (uint32_t)pack->choice_count) {
            return STORYTELLER_ERR_PACK;
        }

        for (local_index = 0U; local_index < scene->choice_count; ++local_index) {
            const storyteller_choice_def_t *choice =
                &pack->choices[(uint16_t)(scene->first_choice_index + local_index)];
            if (choice->id == 0U ||
                choice_id_duplicate_in_scene(pack, scene, local_index)) {
                return STORYTELLER_ERR_PACK;
            }
            if (find_scene(pack, choice->next_scene_id) == NULL) {
                return STORYTELLER_ERR_REFERENCE;
            }
        }
    }
    return STORYTELLER_OK;
}

storyteller_result_t storyteller_state_init(
    const storyteller_pack_t *pack,
    storyteller_state_t *out_state) {
    const storyteller_scene_def_t *start;
    storyteller_result_t result;
    if (out_state == NULL) return STORYTELLER_ERR_NULL;
    result = storyteller_validate_pack(pack);
    if (result != STORYTELLER_OK) return result;
    start = find_scene(pack, pack->start_scene_id);
    memset(out_state, 0, sizeof(*out_state));
    out_state->schema_version = STORYTELLER_STATE_SCHEMA_VERSION;
    out_state->kernel_contract_version = STORYTELLER_KERNEL_CONTRACT_VERSION;
    out_state->pack_version = pack->pack_version;
    out_state->pack_id = pack->pack_id;
    out_state->current_scene_id = start->id;
    out_state->terminal = start->terminal;
    return STORYTELLER_OK;
}

storyteller_result_t storyteller_validate_state(
    const storyteller_pack_t *pack,
    const storyteller_state_t *state) {
    const storyteller_scene_def_t *scene;
    storyteller_result_t result;
    if (state == NULL) return STORYTELLER_ERR_NULL;
    result = storyteller_validate_pack(pack);
    if (result != STORYTELLER_OK) return result;
    if (state->schema_version != STORYTELLER_STATE_SCHEMA_VERSION ||
        state->kernel_contract_version != STORYTELLER_KERNEL_CONTRACT_VERSION ||
        state->pack_version != pack->pack_version ||
        state->pack_id != pack->pack_id) {
        return STORYTELLER_ERR_STATE;
    }
    scene = find_scene(pack, state->current_scene_id);
    if (scene == NULL || state->terminal != scene->terminal || state->terminal > 1U) {
        return STORYTELLER_ERR_STATE;
    }
    return STORYTELLER_OK;
}

static int choice_predicate_passes(
    const storyteller_choice_def_t *choice,
    uint64_t facts) {
    if ((facts & choice->require_all_facts) != choice->require_all_facts) {
        return 0;
    }
    if (choice->require_any_facts != UINT64_C(0) &&
        (facts & choice->require_any_facts) == UINT64_C(0)) {
        return 0;
    }
    if ((facts & choice->forbid_any_facts) != UINT64_C(0)) {
        return 0;
    }
    return 1;
}

static const storyteller_choice_def_t *find_visible_choice(
    const storyteller_pack_t *pack,
    const storyteller_state_t *state,
    uint8_t visible_choice_number) {
    const storyteller_scene_def_t *scene;
    uint8_t local_index;
    uint8_t visible_index = 0U;
    if (pack == NULL || state == NULL || visible_choice_number == 0U) {
        return NULL;
    }
    scene = find_scene(pack, state->current_scene_id);
    if (scene == NULL || state->terminal != 0U) return NULL;
    for (local_index = 0U; local_index < scene->choice_count; ++local_index) {
        const storyteller_choice_def_t *choice =
            &pack->choices[(uint16_t)(scene->first_choice_index + local_index)];
        if (!choice_predicate_passes(choice, state->facts)) continue;
        visible_index = (uint8_t)(visible_index + 1U);
        if (visible_index == visible_choice_number) return choice;
    }
    return NULL;
}

storyteller_result_t storyteller_visible_choice_count(
    const storyteller_pack_t *pack,
    const storyteller_state_t *state,
    uint8_t *out_count) {
    const storyteller_scene_def_t *scene;
    uint8_t local_index;
    storyteller_result_t result;
    if (out_count == NULL) return STORYTELLER_ERR_NULL;
    *out_count = 0U;
    result = storyteller_validate_state(pack, state);
    if (result != STORYTELLER_OK) return result;
    scene = find_scene(pack, state->current_scene_id);
    if (scene == NULL) return STORYTELLER_ERR_STATE;
    if (state->terminal != 0U) return STORYTELLER_OK;
    for (local_index = 0U; local_index < scene->choice_count; ++local_index) {
        const storyteller_choice_def_t *choice =
            &pack->choices[(uint16_t)(scene->first_choice_index + local_index)];
        if (choice_predicate_passes(choice, state->facts)) {
            *out_count = (uint8_t)(*out_count + 1U);
        }
    }
    return STORYTELLER_OK;
}

storyteller_result_t storyteller_visible_choice_id(
    const storyteller_pack_t *pack,
    const storyteller_state_t *state,
    uint8_t visible_choice_number,
    storyteller_choice_id_t *out_choice_id) {
    const storyteller_choice_def_t *choice;
    storyteller_result_t result;
    if (out_choice_id == NULL) return STORYTELLER_ERR_NULL;
    *out_choice_id = 0U;
    result = storyteller_validate_state(pack, state);
    if (result != STORYTELLER_OK) return result;
    choice = find_visible_choice(pack, state, visible_choice_number);
    if (choice == NULL) return STORYTELLER_ERR_CHOICE;
    *out_choice_id = choice->id;
    return STORYTELLER_OK;
}

storyteller_result_t storyteller_choice_is_legal(
    const storyteller_pack_t *pack,
    const storyteller_state_t *state,
    uint8_t visible_choice_number,
    int *out_legal) {
    storyteller_result_t result;
    if (out_legal == NULL) return STORYTELLER_ERR_NULL;
    *out_legal = 0;
    result = storyteller_validate_state(pack, state);
    if (result != STORYTELLER_OK) return result;
    if (find_visible_choice(pack, state, visible_choice_number) != NULL) {
        *out_legal = 1;
    }
    return STORYTELLER_OK;
}

static int16_t saturating_add_i16(int16_t value, int16_t delta) {
    int32_t sum = (int32_t)value + (int32_t)delta;
    if (sum > INT16_MAX) return INT16_MAX;
    if (sum < INT16_MIN) return INT16_MIN;
    return (int16_t)sum;
}

storyteller_result_t storyteller_apply_choice(
    const storyteller_pack_t *pack,
    storyteller_state_t *state,
    uint8_t visible_choice_number) {
    storyteller_state_t next;
    const storyteller_choice_def_t *choice;
    const storyteller_scene_def_t *next_scene;
    storyteller_result_t result;

    if (state == NULL) return STORYTELLER_ERR_NULL;
    result = storyteller_validate_state(pack, state);
    if (result != STORYTELLER_OK) return result;
    choice = find_visible_choice(pack, state, visible_choice_number);
    if (choice == NULL) return STORYTELLER_ERR_CHOICE;
    next_scene = find_scene(pack, choice->next_scene_id);
    if (next_scene == NULL) return STORYTELLER_ERR_REFERENCE;

    next = *state;
    next.facts &= ~choice->clear_facts;
    next.facts |= choice->set_facts;
    next.relationship = saturating_add_i16(
        next.relationship, choice->relationship_delta);
    if (next.accepted_choice_count < UINT16_MAX) {
        next.accepted_choice_count = (uint16_t)(next.accepted_choice_count + 1U);
    }
    next.current_scene_id = next_scene->id;
    next.terminal = next_scene->terminal;

    result = storyteller_validate_state(pack, &next);
    if (result != STORYTELLER_OK) return result;
    *state = next;
    return STORYTELLER_OK;
}

storyteller_result_t storyteller_advance(
    const storyteller_pack_t *pack,
    storyteller_state_t *state) {
    storyteller_state_t next;
    const storyteller_scene_def_t *scene;
    const storyteller_scene_def_t *next_scene;
    storyteller_result_t result;
    if (state == NULL) return STORYTELLER_ERR_NULL;
    result = storyteller_validate_state(pack, state);
    if (result != STORYTELLER_OK) return result;
    scene = find_scene(pack, state->current_scene_id);
    if (scene == NULL) return STORYTELLER_ERR_STATE;
    if (state->terminal != 0U || scene->choice_count != 0U ||
        scene->next_scene_id == 0U) {
        return STORYTELLER_ERR_ADVANCE;
    }
    next_scene = find_scene(pack, scene->next_scene_id);
    if (next_scene == NULL) return STORYTELLER_ERR_REFERENCE;
    next = *state;
    next.current_scene_id = next_scene->id;
    next.terminal = next_scene->terminal;
    result = storyteller_validate_state(pack, &next);
    if (result != STORYTELLER_OK) return result;
    *state = next;
    return STORYTELLER_OK;
}

static uint64_t hash_byte(uint64_t hash, uint8_t value) {
    hash ^= (uint64_t)value;
    return hash * STORYTELLER_FNV64_PRIME;
}

static uint64_t hash_u16(uint64_t hash, uint16_t value) {
    hash = hash_byte(hash, (uint8_t)(value & UINT16_C(0x00ff)));
    return hash_byte(hash, (uint8_t)(value >> 8));
}

static uint64_t hash_u32(uint64_t hash, uint32_t value) {
    hash = hash_u16(hash, (uint16_t)(value & UINT32_C(0x0000ffff)));
    return hash_u16(hash, (uint16_t)(value >> 16));
}

static uint64_t hash_u64(uint64_t hash, uint64_t value) {
    hash = hash_u32(hash, (uint32_t)(value & UINT64_C(0x00000000ffffffff)));
    return hash_u32(hash, (uint32_t)(value >> 32));
}

uint64_t storyteller_state_hash64(const storyteller_state_t *state) {
    uint64_t hash = STORYTELLER_FNV64_OFFSET;
    if (state == NULL) return UINT64_C(0);
    hash = hash_u16(hash, state->schema_version);
    hash = hash_u16(hash, state->kernel_contract_version);
    hash = hash_u32(hash, state->pack_version);
    hash = hash_u64(hash, state->pack_id);
    hash = hash_u16(hash, state->current_scene_id);
    hash = hash_byte(hash, state->terminal);
    hash = hash_u64(hash, state->facts);
    hash = hash_u16(hash, (uint16_t)state->relationship);
    hash = hash_u16(hash, state->accepted_choice_count);
    return hash;
}

const char *storyteller_result_name(storyteller_result_t result) {
    switch (result) {
        case STORYTELLER_OK: return "OK";
        case STORYTELLER_ERR_NULL: return "NULL";
        case STORYTELLER_ERR_VERSION: return "VERSION";
        case STORYTELLER_ERR_PACK: return "PACK";
        case STORYTELLER_ERR_STATE: return "STATE";
        case STORYTELLER_ERR_CHOICE: return "CHOICE";
        case STORYTELLER_ERR_REFERENCE: return "REFERENCE";
        case STORYTELLER_ERR_ADVANCE: return "ADVANCE";
        default: return "UNKNOWN";
    }
}
