package com.mirro.api;

import java.net.URI;
import java.net.http.*;
import java.net.http.HttpRequest;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/boards/{boardId}/objects")
public class BoardController {
    private final HttpClient client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();

    @GetMapping
    public ResponseEntity<String> list(@PathVariable String boardId,
            @RequestAttribute("access") AccessToken t) throws Exception {
        return forward(t, boardId, false, "GET", "", "");
    }

    @PostMapping
    public ResponseEntity<String> create(@PathVariable String boardId,
            @RequestAttribute("access") AccessToken t, @RequestBody String body) throws Exception {
        return forward(t, boardId, true, "POST", "", body);
    }

    @PatchMapping("/{id}")
    public ResponseEntity<String> update(@PathVariable String boardId, @PathVariable String id,
            @RequestAttribute("access") AccessToken t, @RequestBody String body) throws Exception {
        return forward(t, boardId, true, "PATCH", "/" + id, body);
    }

    private ResponseEntity<String> forward(AccessToken t, String boardId, boolean write,
            String method, String suffix, String body) throws Exception {
        boolean canWrite = t.role.equals("owner") || t.role.equals("editor");
        if (!t.boardId.equals(boardId) || (write && !canWrite)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        HttpRequest request = HttpRequest
                .newBuilder(URI.create("http://127.0.0.1:1235/boards/" + boardId + "/objects" + suffix))
                .method(method, HttpRequest.BodyPublishers.ofString(body))
                .build();
        HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
        return ResponseEntity.status(response.statusCode())
                .contentType(MediaType.APPLICATION_JSON)
                .body(response.body());
    }
}