package com.mirro.api;

import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(name = "enable.eval", havingValue = "true")
public class EvalController {
    private final AccessTokenRepository tokens;

    public EvalController(AccessTokenRepository tokens) {
        this.tokens = tokens;
    }

    @PostMapping("/api/eval/session")
    public Map<String, String> session() {
        String boardId = UUID.randomUUID().toString();
        Map<String, String> result = new LinkedHashMap<>();
        result.put("board_id", boardId);
        for (String role : List.of("owner", "editor", "commenter", "viewer")) {
            AccessToken t = new AccessToken();
            t.token = UUID.randomUUID().toString();
            t.boardId = boardId;
            t.userId = UUID.randomUUID().toString();
            t.role = role;
            tokens.save(t);
            result.put(role + "_token", t.token);
        }
        return result;
    }

    @GetMapping("/api/me")
    public Map<String, String> me(@RequestAttribute("access") AccessToken t) {
        return Map.of("board_id", t.boardId, "role", t.role);
    }
}